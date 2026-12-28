import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/services/passwordService.js";
describe("office password verification", () => {
  it("salts passwords and rejects incorrect passwords", async () => {
    const first = await hashPassword("example-long-test-password");
    const second = await hashPassword("example-long-test-password");
    expect(first).not.toBe(second);
    expect(await verifyPassword("example-long-test-password", first)).toBe(true);
    expect(await verifyPassword("wrong", first)).toBe(false);
    expect(await verifyPassword("wrong", undefined)).toBe(false);
    expect(await verifyPassword("wrong", "legacy-placeholder")).toBe(false);
  });
  it("rejects passwords too short", async () => {
    await expect(hashPassword("short")).rejects.toThrow();
  });
});
