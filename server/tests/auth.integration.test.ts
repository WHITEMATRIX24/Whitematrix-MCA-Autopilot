import { it, expect } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { signJwt } from "../src/middleware/auth.js";
import { prisma } from "../src/db/prisma.js";
import { resetPassword, setAccountActive } from "../src/services/accounts.js";
import { hashPassword } from "../src/services/passwordService.js";
const tempDb = it.skipIf(process.env.MCA_TEMP_DB !== "yes");
const password = "synthetic-test-password-123";
const newEmail = () => randomUUID() + "@example.test";
const member = async (role: "admin" | "ca_partner") => {
  const user = await prisma.user.create({ data: { email: newEmail(), role, fullName: "Test", hashedPassword: "unused" } });
  return { ...user, authorization: "Bearer " + signJwt({ sub: user.id, email: user.email, role }) };
};

tempDb("lets the first person on this computer become the administrator, once", async () => {
  const app = createApp();
  const register = (email: string) => request(app).post("/api/v1/auth/register").send({ email, password, fullName: "First Person", role: "ca_associate" });
  const setup = async () => (await request(app).get("/api/v1/auth/setup").expect(200)).body.firstAccount;
  await prisma.user.updateMany({ where: { role: "admin" }, data: { isActive: false } });
  expect(await setup()).toBe(true);
  // Through a proxy the caller may be anyone.
  expect((await request(app).get("/api/v1/auth/setup").set("X-Forwarded-For", "203.0.113.9")).body.firstAccount).toBe(false);
  const outside = newEmail();
  await request(app).post("/api/v1/auth/register").set("X-Forwarded-For", "203.0.113.9").send({ email: outside, password, fullName: "Outside" }).expect(202);
  expect(await prisma.user.findUniqueOrThrow({ where: { email: outside } })).toMatchObject({ isActive: false, role: "ca_associate" });
  const taken = await register(outside).expect(409);
  expect(taken.body.error).toContain("already");

  const [a, b] = [newEmail(), newEmail()];
  const both = await Promise.all([register(a), register(b)]);
  expect(both.map((r) => r.status).sort()).toEqual([201, 202]);
  const made = await prisma.user.findMany({ where: { email: { in: [a, b] }, isActive: true } });
  expect(made).toHaveLength(1);
  expect(made[0]!.role).toBe("admin");
  expect(await prisma.auditLog.count({ where: { resourceId: made[0]!.id, action: "account.first_admin" } })).toBe(1);
  await request(app).post("/api/v1/auth/login").send({ email: made[0]!.email, password }).expect(200);
  expect(await setup()).toBe(false);
});

tempDb("keeps a requested account closed until an administrator approves it", async () => {
  const old = process.env.ALLOW_ACCOUNT_REQUESTS;
  const app = createApp();
  const admin = await member("admin"), partner = await member("ca_partner");
  const as = (who: typeof admin) => ({ Authorization: who.authorization });
  const body = { email: newEmail(), password, fullName: "Synthetic Staff", role: "ca_partner" };
  const register = (sent: object) => request(app).post("/api/v1/auth/register").send(sent);
  const list = async () => (await request(app).get("/api/v1/auth/accounts").set(as(admin)).expect(200)).body.accounts;
  try {
    process.env.ALLOW_ACCOUNT_REQUESTS = "false";
    await register(body).expect(403);
    delete process.env.ALLOW_ACCOUNT_REQUESTS;
    expect((await register({ ...body, email: "nope" }).expect(400)).body.error).toBe("Enter a valid work email.");
    expect((await register({ ...body, password: "short" }).expect(400)).body.error).toContain("12 characters");
    await register(body).expect(202);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: body.email } });
    expect(user).toMatchObject({ isActive: false, role: "ca_partner" });
    expect(user.hashedPassword).not.toBe(password);
    await request(app).post("/api/v1/auth/login").send({ email: body.email, password }).expect(401);
    // Asking again changes nothing and does not reveal that the email is known.
    await register({ ...body, password: "different-password-123" }).expect(202);
    expect((await prisma.user.findUniqueOrThrow({ where: { email: body.email } })).hashedPassword).toBe(user.hashedPassword);
    // Nobody can ask to be an administrator.
    const greedy = { ...body, email: newEmail(), role: "admin" };
    await register(greedy).expect(202);
    expect((await prisma.user.findUniqueOrThrow({ where: { email: greedy.email } })).role).toBe("ca_associate");

    const account = "/api/v1/auth/accounts/" + user.id;
    for (const [method, path] of [["get", "/api/v1/auth/accounts"], ["post", "/api/v1/auth/accounts"], ["post", account + "/approve"], ["post", account + "/password"], ["post", account + "/active"]] as const) {
      await request(app)[method](path).expect(401);
      await request(app)[method](path).set(as(partner)).send({ verifiedFirmMember: true, role: "admin", isActive: true, password }).expect(403);
    }
    const waiting = (await list()).find((a: any) => a.email === body.email);
    expect(waiting).toMatchObject({ waiting: true, role: "ca_partner", fullName: "Synthetic Staff" });
    expect(JSON.stringify(waiting)).not.toContain("assword");
    const approve = (sent: object) => request(app).post(account + "/approve").set(as(admin)).send(sent);
    await approve({ role: "ca_associate" }).expect(400);
    await approve({ verifiedFirmMember: true, role: "owner" }).expect(400);
    // Unblocking is not a way around the identity check.
    await request(app).post(account + "/active").set(as(admin)).send({ isActive: true }).expect(409);
    await approve({ verifiedFirmMember: true, role: "ca_associate" }).expect(200);
    await approve({ verifiedFirmMember: true, role: "ca_associate" }).expect(404);
    const login = await request(app).post("/api/v1/auth/login").send({ email: body.email, password }).expect(200);
    expect(login.body.role).toBe("ca_associate");
    await request(app).get("/api/v1/companies").set("Authorization", "Bearer " + login.body.accessToken).expect(200);
  } finally {
    if (old === undefined) delete process.env.ALLOW_ACCOUNT_REQUESTS; else process.env.ALLOW_ACCOUNT_REQUESTS = old;
  }
});

tempDb("lets an administrator add, reset, block and unblock accounts", async () => {
  const app = createApp();
  const admin = await member("admin");
  const send = (path: string, body: object) => request(app).post("/api/v1/auth/accounts" + path).set("Authorization", admin.authorization).send(body);
  const login = (email: string, secret: string) => request(app).post("/api/v1/auth/login").send({ email, password: secret });
  const body = { email: newEmail(), password, fullName: "Ravi CA", role: "ca_partner" };
  await send("", { ...body, role: "owner" }).expect(400);
  await send("", { ...body, fullName: " " }).expect(400);
  const { id } = (await send("", { ...body, email: " " + body.email.toUpperCase() + " " }).expect(201)).body.account;
  await send("", body).expect(409);
  expect((await login(body.email, password).expect(200)).body.role).toBe("ca_partner");

  await send(`/${id}/password`, { password: "short" }).expect(400);
  await send(`/${id}/password`, { password: "another-synthetic-123" }).expect(200);
  await login(body.email, password).expect(401);
  await login(body.email, "another-synthetic-123").expect(200);
  await send(`/${id}/active`, { isActive: "no" }).expect(400);
  await send(`/${id}/active`, { isActive: false }).expect(200);
  await login(body.email, "another-synthetic-123").expect(401);
  await send(`/${id}/active`, { isActive: true }).expect(200);
  await login(body.email, "another-synthetic-123").expect(200);
  expect((await send(`/${admin.id}/active`, { isActive: false }).expect(409)).body.error).toContain("your own");
  await send(`/${randomUUID()}/active`, { isActive: false }).expect(404);
  await send("/not-an-id/password", { password }).expect(404);
  const log = await prisma.auditLog.findMany({ where: { resourceId: id }, orderBy: { createdAt: "asc" } });
  expect(log.map((l) => l.action)).toEqual(["account.create", "account.password_reset", "account.deactivate", "account.activate"]);
  expect(log.every((l) => l.actorUserId === admin.id)).toBe(true);
}, 20000);

it.skipIf(process.env.MCA_TEMP_DB !== "yes")("ends every session when a password is reset or an account is deactivated", async () => {
  const email = randomUUID() + "@example.test", oldPassword = randomUUID(), newPassword = randomUUID();
  const user = await prisma.user.create({ data: { email, role: "ca_associate", fullName: "Leaver", hashedPassword: await hashPassword(oldPassword) } });
  const admin = await prisma.user.create({ data: { email: randomUUID() + "@example.test", role: "admin", fullName: "Admin", hashedPassword: "unused" } });
  const token = (u: typeof user) => "Bearer " + signJwt({ sub: u.id, email: u.email, role: u.role });
  const app = createApp();
  const login = (password: string) => request(app).post("/api/v1/auth/login").send({ email, password });
  const before = process.env.REQUIRE_REAL_AUTH;
  process.env.REQUIRE_REAL_AUTH = "true";
  try {
    const open = (authorization: string) => request(app).get("/api/v1/companies").set("Authorization", authorization);
    const session = token(user);
    await open(session).expect(200);
    await new Promise((r) => setTimeout(r, 1100)); // Tokens record whole seconds.
    await resetPassword({ email }, newPassword);
    await open(session).expect(401);
    await login(oldPassword).expect(401);
    const fresh = await login(newPassword).expect(200);
    await open("Bearer " + fresh.body.accessToken).expect(200);

    await setAccountActive({ email }, false);
    await open("Bearer " + fresh.body.accessToken).expect(401);
    await login(newPassword).expect(401);
    // Someone who left is not a new request.
    const waiting = await request(app).get("/api/v1/auth/accounts").set("Authorization", token(admin)).expect(200);
    expect(waiting.body.accounts.find((u: any) => u.email === email).waiting).toBe(false);
    await setAccountActive({ email }, true);
    await login(newPassword).expect(200);

    await expect(resetPassword({ email: "nobody@example.test" }, newPassword)).rejects.toThrow("No account uses that email.");
    await expect(resetPassword({ email }, "short")).rejects.toThrow();
    expect(await prisma.auditLog.count({ where: { resourceId: user.id } })).toBe(3);
  } finally { process.env.REQUIRE_REAL_AUTH = before; }
}, 20000);
