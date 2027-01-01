import { z } from "zod";

/**
 * Centralized Hybrid AI service.
 * - Supports three configurable modes:
 *   1. Deterministic only (`AI_PROVIDER=none`, or default when no API key is configured).
 *   2. Deterministic + Gemini (`AI_PROVIDER=gemini` with `GEMINI_API_KEY`).
 *   3. Deterministic + OpenAI (`AI_PROVIDER=openai` with `OPENAI_API_KEY`, or legacy `ENABLE_LABEL_MAPPING=true`).
 * - Single shared gateway across all companies and modules.
 * - Strict company/FY isolation: callers pass only scoped authorized evidence.
 * - Uses external AI only for ambiguous/unmapped items; financial calculations remain deterministic.
 * - Gemini free tier is for development with synthetic/anonymized documents only.
 * - Never logs API keys or confidential document text.
 */

export type AiMode = "none" | "gemini" | "openai";
export type DataClassification = "confidential" | "anonymized" | "synthetic";

export interface ExternalAiAuthorization {
  dataClassification?: DataClassification;
  externalAiAuthorized?: boolean;
}

export interface AiStatus {
  mode: AiMode;
  provider: AiMode;
  model: string | null;
  enabled: boolean;
  defaultPolicy: "deny_confidential";
  requiresExplicitAuthorization: true;
  privacyNote: string;
}

export interface AiUsageMeta {
  provider: Exclude<AiMode, "none">;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  attempts: number;
}

export interface AiCallResult<T> {
  data: T | null;
  usage: AiUsageMeta | null;
  skippedReason?: string;
}

const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const MAX_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 12_000;

export function getAiMode(): AiMode {
  const configured = process.env.AI_PROVIDER?.trim().toLowerCase();

  if (configured === "none" || configured === "deterministic") {
    return "none";
  }
  if (configured === "gemini") {
    return process.env.GEMINI_API_KEY?.trim() ? "gemini" : "none";
  }
  if (configured === "openai") {
    return process.env.OPENAI_API_KEY?.trim() ? "openai" : "none";
  }

  // Backward compatibility with existing OpenAI env flag
  if (
    process.env.ENABLE_LABEL_MAPPING === "true" &&
    Boolean(process.env.OPENAI_API_KEY?.trim())
  ) {
    return "openai";
  }

  return "none";
}

export function isExternalAiAuthorized(auth: ExternalAiAuthorization = {}): boolean {
  const classification = auth.dataClassification ?? "confidential";
  if (classification === "synthetic" || classification === "anonymized") {
    return true;
  }
  return auth.externalAiAuthorized === true && process.env.ALLOW_EXTERNAL_AI === "true";
}

export function getAiModel(mode: AiMode = getAiMode()): string {
  if (mode === "gemini") {
    return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  }
  if (mode === "openai") {
    return process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
  }
  return "";
}

export function getAiStatus(): AiStatus {
  const mode = getAiMode();
  const enabled = mode !== "none";

  let privacyNote = "Deterministic local processing only. No external AI calls.";
  if (mode === "gemini") {
    privacyNote =
      "Gemini free tier: confidential documents blocked by default in all environments; only synthetic/anonymized or explicitly authorized requests permitted.";
  } else if (mode === "openai") {
    privacyNote =
      "OpenAI API (store=false): confidential documents blocked by default in all environments; explicit authorization required.";
  }

  return {
    mode,
    provider: mode,
    model: mode === "none" ? null : getAiModel(mode),
    enabled,
    defaultPolicy: "deny_confidential",
    requiresExplicitAuthorization: true,
    privacyNote,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function executeOpenAiJson<T>(params: {
  systemPrompt: string;
  userPayload: unknown;
  schema: z.ZodType<T>;
  send: typeof fetch;
}): Promise<AiCallResult<T>> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return {
      data: null,
      usage: null,
      skippedReason: "AI disabled (OPENAI_API_KEY is unset).",
    };
  }

  const model = getAiModel("openai");
  let attempts = 0;

  while (attempts <= MAX_RETRIES) {
    attempts += 1;
    try {
      const response = await params.send("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey,
        },
        body: JSON.stringify({
          model,
          store: false,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: JSON.stringify(params.userPayload) },
          ],
        }),
      });

      if ((response.status === 429 || response.status >= 500) && attempts <= MAX_RETRIES) {
        await sleep(Math.min(1000, 150 * attempts));
        continue;
      }

      if (!response.ok) {
        return { data: null, usage: null, skippedReason: `OpenAI HTTP ${response.status}` };
      }

      const rawJson = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
      };

      const content = rawJson.choices?.[0]?.message?.content;
      if (!content) {
        return { data: null, usage: null, skippedReason: "Empty model response." };
      }

      const parsed = params.schema.parse(JSON.parse(content));
      return {
        data: parsed,
        usage: {
          provider: "openai",
          model,
          promptTokens: rawJson.usage?.prompt_tokens ?? 0,
          completionTokens: rawJson.usage?.completion_tokens ?? 0,
          totalTokens: rawJson.usage?.total_tokens ?? 0,
          attempts,
        },
      };
    } catch {
      if (attempts > MAX_RETRIES) {
        return { data: null, usage: null, skippedReason: "AI request failed or invalid JSON schema." };
      }
    }
  }

  return { data: null, usage: null, skippedReason: "Exhausted retries." };
}

async function executeGeminiJson<T>(params: {
  systemPrompt: string;
  userPayload: unknown;
  schema: z.ZodType<T>;
  send: typeof fetch;
}): Promise<AiCallResult<T>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      data: null,
      usage: null,
      skippedReason: "AI disabled (GEMINI_API_KEY is unset).",
    };
  }

  const model = getAiModel("gemini");
  // Pass API key via header (never query string) so it cannot leak in URLs or logs.
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  let attempts = 0;

  while (attempts <= MAX_RETRIES) {
    attempts += 1;
    try {
      const response = await params.send(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: params.systemPrompt }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: JSON.stringify(params.userPayload) }],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
          },
        }),
      });

      if ((response.status === 429 || response.status >= 500) && attempts <= MAX_RETRIES) {
        await sleep(Math.min(1000, 150 * attempts));
        continue;
      }

      if (!response.ok) {
        return { data: null, usage: null, skippedReason: `Gemini HTTP ${response.status}` };
      }

      const rawJson = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          totalTokenCount?: number;
        };
      };

      const content = rawJson.candidates?.[0]?.content?.parts
        ?.filter((part) => !part.thought)
        .map((part) => part.text ?? "")
        .join("")
        .trim();
      if (!content) {
        return { data: null, usage: null, skippedReason: "Empty model response." };
      }

      const parsed = params.schema.parse(JSON.parse(content));
      return {
        data: parsed,
        usage: {
          provider: "gemini",
          model,
          promptTokens: rawJson.usageMetadata?.promptTokenCount ?? 0,
          completionTokens: rawJson.usageMetadata?.candidatesTokenCount ?? 0,
          totalTokens: rawJson.usageMetadata?.totalTokenCount ?? 0,
          attempts,
        },
      };
    } catch {
      if (attempts > MAX_RETRIES) {
        return { data: null, usage: null, skippedReason: "AI request failed or invalid JSON schema." };
      }
    }
  }

  return { data: null, usage: null, skippedReason: "Exhausted retries." };
}

export async function callAiJson<T>(params: {
  systemPrompt: string;
  userPayload: unknown;
  schema: z.ZodType<T>;
  send?: typeof fetch;
  dataClassification?: DataClassification;
  externalAiAuthorized?: boolean;
}): Promise<AiCallResult<T>> {
  const mode = getAiMode();
  if (mode === "none") {
    return {
      data: null,
      usage: null,
      skippedReason:
        "AI disabled (deterministic mode; configure AI_PROVIDER=gemini or openai with its API key).",
    };
  }

  if (!isExternalAiAuthorized(params)) {
    return {
      data: null,
      usage: null,
      skippedReason:
        "External AI blocked: confidential data requires explicit authorization (externalAiAuthorized=true and ALLOW_EXTERNAL_AI=true) or synthetic/anonymized classification.",
    };
  }

  const send = params.send ?? fetch;
  if (mode === "gemini") {
    return executeGeminiJson({ ...params, send });
  }
  return executeOpenAiJson({ ...params, send });
}
