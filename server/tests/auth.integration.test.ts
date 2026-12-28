import { it, expect } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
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
    await prisma.user.update({where:{email},data:{isActive:true}});
    const login=await request(app).post("/api/v1/auth/login").send({email,password}).expect(200);
    expect(login.body.accessToken).toBeTruthy();
    expect(login.body.role).toBe("ca_associate");
    await request(app).get("/api/v1/companies").set("Authorization","Bearer "+login.body.accessToken).expect(200);
  } finally {
    if(old===undefined) delete process.env.ALLOW_ACCOUNT_REQUESTS; else process.env.ALLOW_ACCOUNT_REQUESTS=old;
  }
});
