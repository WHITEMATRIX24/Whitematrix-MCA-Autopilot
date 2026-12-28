import { afterEach, describe, expect, it, vi } from "vitest";
import { suggest } from "../src/pipeline/mapping.js";
import {
  callOpenAiJson,
  explainValidationIssues,
  getAiMode,
  getAiStatus,
  suggestInventoryMappings,
} from "../src/services/aiService.js";
import { z } from "zod";

const sampleEvidence = [
  {
    index: 0,
    text: "Total Revenue from Operations 500000",
    rawValue: "500000",
    location: "P&L!C4",
    financialPeriod: "2025-26",
    unit: "inr",
  },
];

describe("Phase 4 — Hybrid AI Service (None / Gemini / OpenAI)", () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    delete process.env.AI_PROVIDER;
    delete process.env.ENABLE_LABEL_MAPPING;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_MODEL;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.ALLOW_EXTERNAL_AI;
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it("Mode 1 (deterministic only): skips all network calls when no provider or key is configured", async () => {
    const send = vi.fn();
    expect(getAiMode()).toBe("none");
    expect(getAiStatus()).toMatchObject({
      mode: "none",
      provider: "none",
      model: null,
      enabled: false,
    });

    const res = await suggestInventoryMappings({
      companyId: "c-1",
      financialYear: "2025-26",
      evidence: sampleEvidence,
      allowedFieldIds: [329],
      send: send as unknown as typeof fetch,
    });

    expect(send).not.toHaveBeenCalled();
    expect(res.accepted).toEqual([]);
    expect(res.skippedReason).toContain("AI disabled");
  });

  it("Mode 1 (explicit deterministic): ignores API keys when AI_PROVIDER=deterministic", async () => {
    process.env.AI_PROVIDER = "deterministic";
    process.env.GEMINI_API_KEY = "test-placeholder-only";
    process.env.OPENAI_API_KEY = "test-placeholder-only";

    expect(getAiMode()).toBe("none");
    const send = vi.fn();
    const matches = await suggest(["Gross sales"], send as unknown as typeof fetch);
    expect(send).not.toHaveBeenCalled();
    expect(matches.size).toBe(0);
  });

  it("Mode 1 fallback: AI_PROVIDER=gemini without GEMINI_API_KEY stays deterministic", async () => {
    process.env.AI_PROVIDER = "gemini";
    expect(getAiMode()).toBe("none");
    const send = vi.fn();
    const res = await suggestInventoryMappings({
      companyId: "c-1",
      financialYear: "2025-26",
      evidence: sampleEvidence,
      allowedFieldIds: [329],
      send: send as unknown as typeof fetch,
    });
    expect(send).not.toHaveBeenCalled();
    expect(res.accepted).toEqual([]);
  });

  it("Mode 2 (Gemini): sends key via x-goog-api-key header, validates evidence, and rejects fabricated values", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-placeholder";

    expect(getAiMode()).toBe("gemini");
    const status = getAiStatus();
    expect(status).toMatchObject({
      mode: "gemini",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      enabled: true,
    });
    expect(JSON.stringify(status)).not.toContain("test-gemini-placeholder");

    const send = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        usageMetadata: {
          promptTokenCount: 90,
          candidatesTokenCount: 60,
          totalTokenCount: 150,
        },
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    suggestions: [
                      {
                        sourceIndex: 0,
                        inventoryId: 329,
                        suggestedValue: "500000",
                        supportingText: "Total Revenue from Operations 500000",
                        sourceLocation: "P&L!C4",
                        financialPeriod: "2025-26",
                        currency: "INR",
                        unit: "inr",
                        explanation: "Matches revenue line",
                        uncertainty: "Low",
                        alternatives: [],
                      },
                      {
                        sourceIndex: 0,
                        inventoryId: 329,
                        suggestedValue: "0",
                        supportingText: "Total Revenue from Operations 500000",
                        sourceLocation: "P&L!C4",
                        financialPeriod: "2025-26",
                        currency: "INR",
                        unit: "inr",
                        explanation: "Assumed zero",
                        uncertainty: "High",
                        alternatives: [],
                      },
                      {
                        sourceIndex: 0,
                        inventoryId: 10,
                        suggestedValue: "500000",
                        supportingText: "Total Revenue from Operations 500000",
                        sourceLocation: "P&L!C4",
                        financialPeriod: "2025-26",
                        currency: "INR",
                        unit: "inr",
                        explanation: "Disallowed field ID",
                        uncertainty: "High",
                        alternatives: [],
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    });

    const res = await suggestInventoryMappings({
      companyId: "c-1",
      financialYear: "2025-26",
      evidence: sampleEvidence,
      allowedFieldIds: [329],
      dataClassification: "synthetic",
      send: send as unknown as typeof fetch,
    });

    const [url, init] = send.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("generativelanguage.googleapis.com");
    expect(url).toContain("gemini-3.5-flash-lite:generateContent");
    expect(url).not.toContain("test-gemini-placeholder");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "test-gemini-placeholder",
    );

    expect(res.accepted).toHaveLength(1);
    expect(res.accepted[0]).toMatchObject({
      autoVerified: false,
      origin: "ai_suggestion",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
    });
    expect(res.rejectedCount).toBe(2);
    expect(res.usage).toMatchObject({
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      totalTokens: 150,
    });
  });

  it("Mode 2 (Gemini): retries on HTTP 429 and works for mapping.ts suggest() and explainValidationIssues()", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-placeholder";

    const send = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, totalTokenCount: 20 },
          candidates: [
            {
              content: {
                parts: [
                  { text: JSON.stringify({ matches: [{ index: 0, field: "turnover" }] }) },
                ],
              },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 20, totalTokenCount: 35 },
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      explanations: [
                        {
                          ruleId: "BS_BALANCE",
                          explanation: "Assets and liabilities differ.",
                          checkDocuments: ["Balance Sheet"],
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      });

    const matches = await suggest(["Gross sales revenue"], send as unknown as typeof fetch, {
      dataClassification: "synthetic",
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(matches.get(0)).toBe("turnover");

    const explained = await explainValidationIssues({
      companyId: "c-1",
      financialYear: "2025-26",
      issues: [{ ruleId: "BS_BALANCE", message: "Mismatch", fieldKeys: ["totalAssets"] }],
      dataClassification: "synthetic",
      send: send as unknown as typeof fetch,
    });
    expect(explained.explanations).toHaveLength(1);
    expect(explained.usage?.provider).toBe("gemini");
  });

  it("Mode 3 (OpenAI): preserves GPT-4.1 mini, legacy ENABLE_LABEL_MAPPING, and callOpenAiJson isolation", async () => {
    process.env.ENABLE_LABEL_MAPPING = "true";
    process.env.OPENAI_API_KEY = "test-openai-placeholder";

    expect(getAiMode()).toBe("openai");
    expect(getAiStatus()).toMatchObject({
      mode: "openai",
      provider: "openai",
      model: "gpt-4.1-mini",
      enabled: true,
    });

    const send = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
        choices: [
          {
            message: {
              content: JSON.stringify({
                suggestions: [
                  {
                    sourceIndex: 0,
                    inventoryId: 329,
                    suggestedValue: "500000",
                    supportingText: "Total Revenue from Operations 500000",
                    sourceLocation: "P&L!C4",
                    financialPeriod: "2025-26",
                    currency: "INR",
                    unit: "inr",
                    explanation: "Matches revenue line",
                    uncertainty: "Low",
                    alternatives: [],
                  },
                  {
                    sourceIndex: 0,
                    inventoryId: 329,
                    suggestedValue: "999999",
                    supportingText: "Total Revenue from Operations 500000",
                    sourceLocation: "P&L!C4",
                    financialPeriod: "2025-26",
                    currency: "INR",
                    unit: "inr",
                    explanation: "Hallucinated",
                    uncertainty: "High",
                    alternatives: [],
                  },
                ],
              }),
            },
          },
        ],
      }),
    });

    const res = await suggestInventoryMappings({
      companyId: "c-1",
      financialYear: "2025-26",
      evidence: sampleEvidence,
      allowedFieldIds: [329],
      dataClassification: "synthetic",
      send: send as unknown as typeof fetch,
    });

    const [url, init] = send.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    const parsedBody = JSON.parse(String(init.body));
    expect(parsedBody.model).toBe("gpt-4.1-mini");
    expect(parsedBody.store).toBe(false);
    expect(parsedBody.response_format).toEqual({ type: "json_object" });

    expect(res.accepted).toHaveLength(1);
    expect(res.accepted[0]).toMatchObject({
      autoVerified: false,
      origin: "ai_suggestion",
      provider: "openai",
      model: "gpt-4.1-mini",
    });
    expect(res.rejectedCount).toBe(1);
    expect(res.usage?.totalTokens).toBe(200);

    // callOpenAiJson must never silently route to Gemini
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-placeholder";
    const blockedSend = vi.fn();
    const openAiOnly = await callOpenAiJson({
      systemPrompt: "test",
      userPayload: {},
      schema: z.object({ ok: z.boolean() }),
      send: blockedSend as unknown as typeof fetch,
    });
    expect(blockedSend).not.toHaveBeenCalled();
    expect(openAiOnly.data).toBeNull();
  });

  it("Cost minimization & explicit authorization guard: blocks confidential docs EVEN in development mode", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-placeholder";
    process.env.NODE_ENV = "development";

    const send = vi.fn();
    const skipped = await suggestInventoryMappings({
      companyId: "c-1",
      financialYear: "2025-26",
      evidence: sampleEvidence,
      allowedFieldIds: [329],
      resolvedFieldIds: [329],
      dataClassification: "synthetic",
      send: send as unknown as typeof fetch,
    });
    expect(send).not.toHaveBeenCalled();
    expect(skipped.skippedReason).toContain("deterministically");

    // Default (omitted dataClassification -> confidential) MUST be blocked even in development mode!
    const devBlocked = await suggestInventoryMappings({
      companyId: "c-1",
      financialYear: "2025-26",
      evidence: sampleEvidence,
      allowedFieldIds: [329],
      send: send as unknown as typeof fetch,
    });
    expect(send).not.toHaveBeenCalled();
    expect(devBlocked.skippedReason).toContain("confidential");

    // Explicit confidential + no ALLOW_EXTERNAL_AI MUST also be blocked!
    const explicitConfBlocked = await suggestInventoryMappings({
      companyId: "c-1",
      financialYear: "2025-26",
      evidence: sampleEvidence,
      allowedFieldIds: [329],
      dataClassification: "confidential",
      externalAiAuthorized: true,
      send: send as unknown as typeof fetch,
    });
    expect(send).not.toHaveBeenCalled();
    expect(explicitConfBlocked.skippedReason).toContain("ALLOW_EXTERNAL_AI=true");

    // mapping.ts suggest() defaults to confidential and blocks in development mode
    const labelBlocked = await suggest(["Client revenue"], send as unknown as typeof fetch);
    expect(send).not.toHaveBeenCalled();
    expect(labelBlocked.size).toBe(0);
    expect(getAiStatus().defaultPolicy).toBe("deny_confidential");
  });
});
