import { it, expect } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { signJwt } from "../src/middleware/auth.js";
import { prisma } from "../src/db/prisma.js";
import { PrismaAutofillDataProvider } from "../src/services/pocDataService.js";

it.skipIf(process.env.MCA_TEMP_DB !== "yes")("reconciles simultaneous uploads and gates the extension on CA review",async()=>{
  const app = createApp({autofillProvider:new PrismaAutofillDataProvider()});
  const user = await prisma.user.create({data:{email:randomUUID()+"@example.test",fullName:"Test CA",hashedPassword:"unused"}});
  const company = await prisma.company.create({data:{name:"Test Private Limited",cin:"U72900MH2020PTC000001"}});
  await prisma.companyAccess.create({data:{userId:user.id,companyId:company.id}});
  const auth = "Bearer "+signJwt({sub:user.id,email:user.email,role:"ca_associate"});
  const base = "/api/v1/companies/"+company.id;
  async function upload(value:string,formType="AOC-4",content?:string, year="2025-26") {
    const result = await request(app).post(base+"/documents").set("Authorization",auth)
      .field("formType",formType).field("financialYear",formType==="DIR-12"?"":year).attach("file",Buffer.from(content ?? "CIN,Turnover,Financial Year\n"+company.cin+","+value+",2025-26"),value+".csv");
    expect(result.status,JSON.stringify(result.body)).toBe(202);
    await expect.poll(async()=> {
      const job = await prisma.processingJob.findUniqueOrThrow({where:{id:result.body.jobId}});
      return job.errorMessage ?? job.status;
    },{timeout:8000}).toBe("completed");
  }
  const get = async (path:string) => (await request(app).get(base+path).set("Authorization",auth).expect(200)).body;
  await Promise.all([upload("1234"),upload("5000")]);
  const review = await get("/extraction-review?formType=AOC-4");
  expect(review.fields.find((f:any)=>f.fieldKey==="turnover").validationStatus).toBe("conflict");
  expect(review.fields.find((f:any)=>f.fieldKey==="netWorth").validationStatus).toBe("missing");
  const candidates = review.candidates.filter((c:any)=>c.fieldKey==="turnover");
  expect(candidates).toHaveLength(2);
  expect(candidates[0].sourceReference.page).toBe(1);
  expect(candidates[0].confidenceScore).toBeGreaterThan(0);
  expect((await get("/autofill/AOC-4")).verifiedValues).toEqual({});
  const url = "/api/v1/filings/"+review.filing.id+"/fields/turnover/review";
  const body = {action:"approve",candidateId:candidates[0].id};
  await request(app).post(url).set("Authorization","Bearer "+signJwt({sub:user.id,email:user.email,role:"reviewer"})).send(body).expect(403);
  await request(app).post(url).set("Authorization",auth).send(body).expect(200);
  expect((await get("/autofill/AOC-4")).verifiedValues.turnover).toBe(candidates[0].extractedValue);
  await upload("9000");
  expect((await get("/autofill/AOC-4")).reviewedFields).toEqual([]);
  await upload("1100","DIR-12",[
    "CIN,"+company.cin,"Company Name,Test Private Limited","DIN,00001234",
    "Director Name,Sample Name","Designation,Additional Director",
    "Date of Appointment,20/07/2025","Director Email,example@example.test"
  ].join("\n"));
  const dir = await get("/extraction-review?formType=DIR-12");
  expect(dir.candidates).toHaveLength(8);
  for(const candidate of dir.candidates) {
    await request(app).post("/api/v1/filings/"+dir.filing.id+"/fields/"+candidate.fieldKey+"/review")
      .set("Authorization",auth).send({action:"approve",candidateId:candidate.id}).expect(200);
  }
  const promote = "/api/v1/filings/"+dir.filing.id+"/fields/companyName/promote";
  const firstFact = (await request(app).post(promote).set("Authorization",auth).expect(200)).body.fact;
  const secondFact = (await request(app).post(promote).set("Authorization",auth).expect(200)).body.fact;
  expect(secondFact.version).toBe(firstFact.version+1);
  expect(await prisma.companyFact.count({where:{companyId:company.id,factKey:"companyName",isCurrent:true}})).toBe(1);
  expect((await prisma.companyFact.findUniqueOrThrow({where:{id:firstFact.id}})).supersededByFactId).toBe(secondFact.id);
  const payload = await get("/autofill/DIR-12");
  expect(payload.validation.isValid).toBe(true);
  expect(payload.verifiedValues.din).toBe("00001234");
  expect(payload.verifiedValues.effectiveDate).toBe("2025-07-20");
  expect((await get("/extraction-review?formType=DIR-12")).filing.formType).toBe("DIR-12");
  expect(await prisma.filing.count({where:{companyId:company.id}})).toBe(2);
  const source=dir.candidates.find((c:any)=>c.fieldKey==="din");
  const path=base+"/documents/"+source.documentId;
  await request(app).delete(path).set("Authorization","Bearer "+signJwt({sub:user.id,email:user.email,role:"reviewer"})).expect(403);
  await request(app).delete(path).set("Authorization",auth).expect(204);
  await request(app).delete(path).set("Authorization",auth).expect(404);
  await request(app).get(path+"/file").set("Authorization",auth).expect(404);
  expect((await get("/documents")).documents).toHaveLength(3);
  expect((await get("/extraction-review?formType=DIR-12")).candidates).toHaveLength(0);
  expect((await get("/autofill/DIR-12")).verifiedValues).toEqual({});
  await request(app).post("/api/v1/filings/"+dir.filing.id+"/fields/din/review")
    .set("Authorization",auth).send({action:"approve",candidateId:source.id}).expect(400);
  expect(await prisma.auditLog.count({where:{resourceId:source.documentId,action:"document.archived"}})).toBe(1);
  await upload("1200","DIR-12","DIN,00009876");
  const after=await get("/extraction-review?formType=DIR-12");
  expect(after.candidates).toHaveLength(1);
  expect(after.fields.find((f:any)=>f.fieldKey==="din").validationStatus).not.toBe("conflict");
  await upload("2024","AOC-4","Turnover,2024\nFinancial Year,2024-25","2024-25");
  const priorDocs=await get("/documents?financialYear=2024-25");
  expect(priorDocs.documents.length).toBeGreaterThan(0);
  expect(priorDocs.documents.every((d:any)=>d.yearLabel==="2024-25" && !d.ocrMetadata)).toBe(true);
  const original=await prisma.document.findUniqueOrThrow({where:{id:priorDocs.documents[0].id}});
  expect(original.storageKey).toMatch(new RegExp("^"+company.id+"/2024-25/originals/[a-f0-9-]+$"));
  const older = await get("/extraction-review?formType=AOC-4&financialYear=2024-25");
  const newer = await get("/extraction-review?formType=AOC-4&financialYear=2025-26");
  expect(older.filing.id).not.toBe(newer.filing.id);
  expect(older.candidates.filter((c:any)=>c.fieldKey==="turnover").map((c:any)=>c.extractedValue)).toEqual(["2024"]);
  expect((await get("/autofill/AOC-4?financialYear=2024-25")).filing.id).toBe(older.filing.id);
  for (const [form,kind] of [["MGT-7","Other"],["MGT-7A","Small company"]] as const) {
    await upload(form,form,"Company class,Number of board meetings,Board meeting dates,ADT-1 SRN\n"+kind+',2,"01/05/2025, 2025-08-22",A12345678');
    const result = await get("/extraction-review?formType="+form+"&financialYear=2025-26");
    expect(result.candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({fieldKey:"companyClass",extractedValue:kind}),
      expect.objectContaining({fieldKey:"boardMeetingDates",extractedValue:"2025-05-01, 2025-08-22"}),
    ]));
    expect(result.candidates.some((c:any)=>c.fieldKey==="adt1Srn")).toBe(false);
    expect((await get("/autofill/"+form)).verifiedValues).toEqual({});
  }
},30000);
