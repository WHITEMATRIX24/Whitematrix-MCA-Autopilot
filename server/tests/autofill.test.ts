import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { signJwt } from "../src/middleware/auth.js";
import {
  SyntheticPocDataProvider,
  type AutofillDataProvider,
} from "../src/services/pocDataService.js";

describe("Autofill POC APIs", () => {
  const app = createApp({
    dbHealthCheck: async () => ({ ok: true, detail: "connected" }),
    autofillProvider: new SyntheticPocDataProvider(),
  });

  it("rejects unauthenticated requests to /companies", async () => {
    const res = await request(app).get("/api/v1/companies");
    expect(res.status).toBe(401);
  });

  it("enforces RBAC on /companies/:companyId/autofill/:formType", async () => {
    const reviewerToken = signJwt({
      sub: "u-rev",
      email: "reviewer@placeholder.example",
      role: "reviewer",
    });

    const res = await request(app)
      .get("/api/v1/companies/11111111-1111-4111-8111-111111111111/autofill/DIR-12")
      .set("Authorization", `Bearer ${reviewerToken}`);

    expect(res.status).toBe(403);
  });

  it("returns verified DIR-12 autofill payload for authorized CA associate", async () => {
    const tokenRes = await request(app)
      .post("/api/v1/auth/poc-token")
      .send({ role: "ca_associate" });
    expect(tokenRes.status).toBe(200);

    const token = tokenRes.body.accessToken as string;

    const companiesRes = await request(app)
      .get("/api/v1/companies")
      .set("Authorization", `Bearer ${token}`);
    expect(companiesRes.status).toBe(200);
    expect(companiesRes.body.companies).toHaveLength(1);

    const companyId = companiesRes.body.companies[0].id as string;
    const autofillRes = await request(app)
      .get(`/api/v1/companies/${companyId}/autofill/DIR-12`)
      .set("Authorization", `Bearer ${token}`);

    expect(autofillRes.status).toBe(200);
    expect(autofillRes.body.isSyntheticPocData).toBe(true);
    expect(autofillRes.body.verifiedValues.cin).toBe("U72900MH2020PTC000001");
    expect(autofillRes.body.validation.isValid).toBe(true);
    expect(autofillRes.body.formMapping.formType).toBe("DIR-12");
  });

  it("returns 409 when company is archived", async () => {
    const archivedProvider: AutofillDataProvider = {
      listActiveCompanies: async () => [],
      getCompanyAutofillData: async (companyId, formType) => {
        const inner = new SyntheticPocDataProvider();
        const { assertCompanyNotArchived } = await import("../src/services/archivalGuard.js");
        assertCompanyNotArchived({ id: companyId, archivedAt: new Date() });
        return inner.getCompanyAutofillData(companyId, formType);
      },
    };

    const archivedApp = createApp({ autofillProvider: archivedProvider });
    const caToken = signJwt({
      sub: "u-ca",
      email: "ca@placeholder.example",
      role: "ca_partner",
    });

    const res = await request(archivedApp)
      .get("/api/v1/companies/11111111-1111-4111-8111-111111111111/autofill/DIR-12")
      .set("Authorization", `Bearer ${caToken}`);

    expect(res.status).toBe(409);
  });
});
