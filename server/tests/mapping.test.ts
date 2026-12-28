import { it, expect, vi, afterEach } from "vitest";
import { suggest } from "../src/pipeline/mapping.js";
afterEach(() => vi.unstubAllEnvs());
it("accepts only evidence indexes and known financial labels", async () => {
  vi.stubEnv("OPENAI_API_KEY", "mock").stubEnv("ENABLE_LABEL_MAPPING", "true");
  for (const [match, size] of [
    [{ index: 0, field: "totalIncome" }, 1],
    [{ index: 1, field: "totalIncome" }, 0],
    [{ index: 0, field: "cin" }, 0],
    [{ index: 0, field: "totalIncome", value: "100" }, 0],
  ] as const) {
    const send = async () =>
      Response.json({
        choices: [
          { message: { content: JSON.stringify({ matches: [match] }) } },
        ],
      });
    expect((await suggest(["Gross income"], send, { dataClassification: "synthetic" })).size).toBe(size);
  }
  expect(
    (
      await suggest(["Gross income"], async () => {
        throw Error();
      }, { dataClassification: "synthetic" })
    ).size,
  ).toBe(0);
});
