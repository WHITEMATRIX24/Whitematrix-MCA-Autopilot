import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
const KEY_LENGTH = 64;
const MAX_PASSWORD_BYTES = 1024;
const FALLBACK = "scrypt$" + "0".repeat(32) + "$" + "0".repeat(128);
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, KEY_LENGTH, { N: 16384, r: 8, p: 1 }, (error, key) => error ? reject(error) : resolve(key)));
}
export async function hashPassword(password: string) {
  if (password.length < 12 || Buffer.byteLength(password) > MAX_PASSWORD_BYTES) throw new Error("Use a password of at least 12 characters and at most 1024 bytes.");
  const salt = randomBytes(16);
  return "scrypt$" + salt.toString("hex") + "$" + (await derive(password, salt)).toString("hex");
}
export async function verifyPassword(password: string, encoded: string | null | undefined) {
  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) return false;
  const format = /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/;
  const valid = typeof encoded === "string" && format.test(encoded);
  const [, salt, hash] = (valid ? encoded! : FALLBACK).split("$");
  const actual = await derive(password, Buffer.from(salt, "hex"));
  return timingSafeEqual(actual, Buffer.from(hash, "hex")) && valid;
}
