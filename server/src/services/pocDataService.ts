import {
  getFormMapping,
  validateFormPayload,
  type FormMappingDefinition,
  type FormType,
  type ValidationResult,
} from "@mca-autopilot/schemas";
import { prisma } from "../db/prisma.js";
import { assertCompanyNotArchived } from "./archivalGuard.js";

export interface CompanySummary {
  id: string;
  name: string;
  cin: string;
  companyType: string;
  archivedAt: Date | null;
}

export interface AutofillPayloadResponse {
  isSyntheticPocData: boolean;
  company: {
    id: string;
    name: string;
    cin: string;
  };
  filing: {
    id: string;
    formType: FormType;
    formVersion: string;
    financialYear: string;
    status: string;
  };
  reviewedFields?: {key:string; label:string; value:string}[];
  verifiedValues: Record<string, string>;
  validation: ValidationResult;
  formMapping: FormMappingDefinition;
}

export interface AutofillDataProvider {
  listActiveCompanies(userId?:string): Promise<CompanySummary[]>;
  getCompanyAutofillData(
    companyId: string,
    formType: FormType,
    financialYear?: string,
  ): Promise<AutofillPayloadResponse | null>;
}

export class PrismaAutofillDataProvider implements AutofillDataProvider {
  async listActiveCompanies(userId?:string): Promise<CompanySummary[]> {
    return prisma.company.findMany({
      where: { archivedAt: null, ...(userId ? {access:{some:{userId}}} : {}) },
      select: {
        id: true,
        name: true,
        cin: true,
        companyType: true,
        archivedAt: true,
      },
      orderBy: { name: "asc" },
    });
  }

  async getCompanyAutofillData(
    companyId: string,
    formType: FormType,
    financialYear?: string,
  ): Promise<AutofillPayloadResponse | null> {
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true, name: true, cin: true, archivedAt: true },
    });
    if (!company) {
      return null;
    }
    assertCompanyNotArchived(company);

    const filing = await prisma.filing.findFirst({
      where: {
        companyId,
        formType,
        ...(financialYear ? {financialYear} : {}),
        archivedAt: null,
      },
      orderBy: { createdAt: "desc" },
      include: {
        fields: true,
      },
    });

    if (!filing) {
      return null;
    }

    const currentFacts = getFormMapping(formType, filing.formVersion).financialYearRequired ? [] : await prisma.companyFact.findMany({
      where: {
        companyId,
        isCurrent: true,
        verifiedById:{not:null},
        AND:[{OR:[{sourceDocumentId:null},{sourceDocument:{archivedAt:null}}]}],
        OR:[{financialYear:null},{financialYear:filing.financialYear}],
      },
    });

    const verifiedValues: Record<string, string> = {};
    for (const fact of currentFacts) {
      const val = (fact.factValue as { value?: string } | null)?.value;
      if (typeof val === "string" && val.trim() !== "") {
        verifiedValues[fact.factKey] = val;
      }
    }

    for (const field of filing.fields) {
      if (field.reviewedById && field.validationStatus === "valid" && ["approved","edited"].includes(field.reviewStatus) && field.verifiedValue !== null) {
        verifiedValues[field.fieldKey] = field.verifiedValue;
      } else if (field.validationStatus !== "missing" || field.reviewStatus === "rejected") {
        delete verifiedValues[field.fieldKey];
      }
    }

    const formMapping = getFormMapping(formType, filing.formVersion);
    const reviewedFields = filing.fields.filter(f => f.reviewedById && ["approved","edited"].includes(f.reviewStatus) && f.validationStatus === "valid" && f.verifiedValue?.trim())
      .map(f => ({key:f.fieldKey,label:f.fieldLabel,value:f.verifiedValue!}));
    for (const key of Object.keys(verifiedValues)) {
      if (!formMapping.fields.some(field => field.fieldKey === key)) delete verifiedValues[key];
    }
    const validation = validateFormPayload(formType, verifiedValues, filing.formVersion);

    return {
      isSyntheticPocData: false,
      reviewedFields,
      company: { id: company.id, name: company.name, cin: company.cin },
      filing: {
        id: filing.id,
        formType: filing.formType as FormType,
        formVersion: filing.formVersion,
        financialYear: filing.financialYear,
        status: filing.status,
      },
      verifiedValues,
      validation,
      formMapping,
    };
  }
}

/**
 * Synthetic POC provider for local extension testing before PostgreSQL migrations are run.
 * Never enabled in production.
 */
export class SyntheticPocDataProvider implements AutofillDataProvider {
  private readonly companies: CompanySummary[] = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Placeholder Tech Solutions Private Limited",
      cin: "U72900MH2020PTC000001",
      companyType: "Private Limited",
      archivedAt: null,
    },
  ];

  async listActiveCompanies(userId?:string): Promise<CompanySummary[]> {
    return this.companies.filter((c) => c.archivedAt === null);
  }

  async getCompanyAutofillData(
    companyId: string,
    formType: FormType,
    financialYear?: string,
  ): Promise<AutofillPayloadResponse | null> {
    const company = this.companies.find((c) => c.id === companyId);
    if (!company) {
      return null;
    }
    assertCompanyNotArchived(company);

    if (formType !== "DIR-12") {
      return null;
    }

    const formMapping = getFormMapping("DIR-12", "2026.1");
    const verifiedValues: Record<string, string> = {
      cin: company.cin,
      companyName: company.name,
      eventType: "Appointment",
      din: "00000001",
      directorName: "Sample Director Name",
      designation: "Additional Director",
      effectiveDate: "2026-12-01",
      directorEmail: "director@placeholder.example",
    };

    const validation = validateFormPayload("DIR-12", verifiedValues, "2026.1");

    return {
      isSyntheticPocData: true,
      company: { id: company.id, name: company.name, cin: company.cin },
      filing: {
        id: "22222222-2222-4222-8222-222222222222",
        formType: "DIR-12",
        formVersion: "2026.1",
        financialYear: "2026-27",
        status: "verified",
      },
      verifiedValues,
      validation,
      formMapping,
    };
  }
}
