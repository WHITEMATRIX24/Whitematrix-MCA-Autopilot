import { it, expect } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { signJwt } from "../src/middleware/auth.js";
import { prisma } from "../src/db/prisma.js";
import { resetPassword, setAccountActive } from "../src/services/accounts.js";
import { hashPassword } from "../src/services/passwordService.js";
it.skipIf(process.env.MCA_TEMP_DB !== "yes")("requires approval before login and preserves existing accounts",async()=>{
  const old=process.env.ALLOW_ACCOUNT_REQUESTS;
  const app=createApp();
  const email=randomUUID()+"@example.test";
  const password="synthetic-test-password-123";
  const body={email,password,fullName:"Synthetic Staff",role:"admin"};
  try {
    process.env.ALLOW_ACCOUNT_REQUESTS="false";
    await request(app).post("/api/v1/auth/register").send(body).expect(403);
    process.env.ALLOW_ACCOUNT_REQUESTS="true";
    await request(app).post("/api/v1/auth/register").send(body).expect(202);
    const user=await prisma.user.findUniqueOrThrow({where:{email}});
    expect(user.isActive).toBe(false);
    expect(user.role).toBe("ca_associate");
    expect(user.hashedPassword).not.toBe(password);
    await request(app).post("/api/v1/auth/login").send({email,password}).expect(401);
    await request(app).post("/api/v1/auth/register").send({...body,password:"different-password-123"}).expect(202);
    expect((await prisma.user.findUniqueOrThrow({where:{email}})).hashedPassword).toBe(user.hashedPassword);
    const account=async(role:"admin"|"ca_partner")=>{
      const made=await prisma.user.create({data:{email:randomUUID()+"@example.test",role,fullName:"Test",hashedPassword:"unused"}});
      return "Bearer "+signJwt({sub:made.id,email:made.email,role});
    };
    const admin=await account("admin"), partner=await account("ca_partner");
    const approval="/api/v1/auth/pending-users/"+user.id+"/approve";
    await request(app).get("/api/v1/auth/pending-users").set("Authorization",partner).expect(403);
    await request(app).post(approval).set("Authorization",partner).send({verifiedFirmMember:true}).expect(403);
    const waiting=await request(app).get("/api/v1/auth/pending-users").set("Authorization",admin).expect(200);
    expect(waiting.body.users.map((u:any)=>u.email)).toContain(email);
    await request(app).post(approval).set("Authorization",admin).send({}).expect(400);
    await request(app).post(approval).set("Authorization",admin).send({verifiedFirmMember:true}).expect(200);
    await request(app).post(approval).set("Authorization",admin).send({verifiedFirmMember:true}).expect(404);
    const login=await request(app).post("/api/v1/auth/login").send({email,password}).expect(200);
    expect(login.body.accessToken).toBeTruthy();
    expect(login.body.role).toBe("ca_associate");
    await request(app).get("/api/v1/companies").set("Authorization","Bearer "+login.body.accessToken).expect(200);
  } finally {
    if(old===undefined) delete process.env.ALLOW_ACCOUNT_REQUESTS; else process.env.ALLOW_ACCOUNT_REQUESTS=old;
  }
});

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
    await resetPassword(email, newPassword);
    await open(session).expect(401);
    await login(oldPassword).expect(401);
    const fresh = await login(newPassword).expect(200);
    await open("Bearer " + fresh.body.accessToken).expect(200);

    await setAccountActive(email, false);
    await open("Bearer " + fresh.body.accessToken).expect(401);
    await login(newPassword).expect(401);
    // Someone who left is not a new request.
    const waiting = await request(app).get("/api/v1/auth/pending-users").set("Authorization", token(admin)).expect(200);
    expect(waiting.body.users.some((u: any) => u.email === email)).toBe(false);
    await setAccountActive(email, true);
    await login(newPassword).expect(200);

    await expect(resetPassword("nobody@example.test", newPassword)).rejects.toThrow("No account uses that email.");
    await expect(resetPassword(email, "short")).rejects.toThrow();
    expect(await prisma.auditLog.count({ where: { resourceId: user.id } })).toBe(3);
  } finally { process.env.REQUIRE_REAL_AUTH = before; }
}, 20000);
