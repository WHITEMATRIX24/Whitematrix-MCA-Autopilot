import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { suggest } from "../src/pipeline/mapping.js";
import { callAiJson, getAiMode, getAiStatus } from "../src/services/aiService.js";

const schema = z.object({ ok: z.boolean() });
const ask = (send: unknown, extra: object = { dataClassification: "synthetic" }) =>
  callAiJson({ systemPrompt: "test", userPayload: {}, schema, send: send as typeof fetch, ...extra });
const gemini = (body: object) => Response.json({
  usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 60, totalTokenCount: 150 },
  candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }],
});

afterEach(() => vi.unstubAllEnvs());
// The developer's own settings must not decide these results.
function settings(values: Record<string, string>) {
  for (const key of ["AI_PROVIDER", "ENABLE_LABEL_MAPPING", "OPENAI_API_KEY", "OPENAI_MODEL", "GEMINI_API_KEY", "GEMINI_MODEL", "ALLOW_EXTERNAL_AI"])
    vi.stubEnv(key, values[key] ?? "");
}

it("calls nobody without a provider, without a key, or when set to deterministic", async () => {
  const send = vi.fn();
  for (const values of [{}, { AI_PROVIDER: "gemini" }, { AI_PROVIDER: "deterministic", GEMINI_API_KEY: "test", OPENAI_API_KEY: "test" }]) {
    settings(values);
    expect(getAiMode()).toBe("none");
    expect(getAiStatus()).toMatchObject({ mode: "none", model: null, enabled: false });
    expect((await ask(send)).skippedReason).toContain("AI disabled");
    expect((await suggest(["Gross sales"], send as unknown as typeof fetch)).size).toBe(0);
  }
  expect(send).not.toHaveBeenCalled();
});

it("sends the Gemini key in a header only and rejects an unexpected answer", async () => {
  settings({ AI_PROVIDER: "gemini", GEMINI_API_KEY: "test-gemini-placeholder" });
  expect(getAiStatus()).toMatchObject({ mode: "gemini", model: "gemini-3.5-flash-lite", enabled: true });
  expect(JSON.stringify(getAiStatus())).not.toContain("test-gemini-placeholder");
  const send = vi.fn().mockResolvedValueOnce(gemini({ ok: true }));
  const res = await ask(send);
  const [url, init] = send.mock.calls[0] as [string, RequestInit];
  expect(url).toContain("gemini-3.5-flash-lite:generateContent");
  expect(url).not.toContain("test-gemini-placeholder");
  expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-gemini-placeholder");
  expect(res).toMatchObject({ data: { ok: true }, usage: { provider: "gemini", totalTokens: 150 } });
  expect((await ask(vi.fn(async () => gemini({ ok: "made up" })))).data).toBeNull();
});

it("retries a busy Gemini and returns the matched label", async () => {
  settings({ AI_PROVIDER: "gemini", GEMINI_API_KEY: "test-gemini-placeholder" });
  const send = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(gemini({ matches: [{ index: 0, field: "turnover" }] }));
  const matches = await suggest(["Gross sales revenue"], send as unknown as typeof fetch, { dataClassification: "synthetic" });
  expect(send).toHaveBeenCalledTimes(2);
  expect(matches.get(0)).toBe("turnover");
});

it("asks OpenAI not to store anything", async () => {
  settings({ ENABLE_LABEL_MAPPING: "true", OPENAI_API_KEY: "test-openai-placeholder" });
  expect(getAiStatus()).toMatchObject({ mode: "openai", model: "gpt-4.1-mini", enabled: true });
  const send = vi.fn().mockResolvedValue(Response.json({
    usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
    choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
  }));
  const res = await ask(send);
  const [url, init] = send.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("https://api.openai.com/v1/chat/completions");
  expect(JSON.parse(String(init.body))).toMatchObject({ model: "gpt-4.1-mini", store: false, response_format: { type: "json_object" } });
  expect(res).toMatchObject({ data: { ok: true }, usage: { provider: "openai", totalTokens: 200 } });
});

it("blocks confidential documents, in development too, unless both permissions are given", async () => {
  settings({ AI_PROVIDER: "gemini", GEMINI_API_KEY: "test-gemini-placeholder" });
  vi.stubEnv("NODE_ENV", "development");
  const send = vi.fn(async () => gemini({ ok: true }));
  expect((await ask(send, {})).skippedReason).toContain("confidential");
  expect((await ask(send, { dataClassification: "confidential", externalAiAuthorized: true })).skippedReason).toContain("ALLOW_EXTERNAL_AI=true");
  expect((await suggest(["Client revenue"], send as unknown as typeof fetch)).size).toBe(0);
  expect(send).not.toHaveBeenCalled();
  vi.stubEnv("ALLOW_EXTERNAL_AI", "true");
  expect((await ask(send, { externalAiAuthorized: true })).data).toEqual({ ok: true });
});
