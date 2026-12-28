-- CreateTable
CREATE TABLE "company_access" (
    "companyId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "company_access_pkey" PRIMARY KEY ("companyId","userId")
);

-- CreateTable
CREATE TABLE "financial_years" (
    "companyId" UUID NOT NULL,
    "label" VARCHAR(7) NOT NULL,
    "start" DATE NOT NULL,
    "end" DATE NOT NULL,

    CONSTRAINT "financial_years_pkey" PRIMARY KEY ("companyId","label")
);

-- CreateTable
CREATE TABLE "parties" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,

    CONSTRAINT "parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "master_versions" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "partyId" UUID,
    "recordKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "reason" TEXT NOT NULL,
    "documentId" UUID,
    "location" TEXT,
    "proposedBy" UUID NOT NULL,
    "proposedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedBy" UUID,
    "verifiedAt" TIMESTAMPTZ,
    "status" TEXT NOT NULL DEFAULT 'pending',

    CONSTRAINT "master_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_access_userId_idx" ON "company_access"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "parties_kind_identifier_key" ON "parties"("kind", "identifier");

-- CreateIndex
CREATE UNIQUE INDEX "parties_id_kind_key" ON "parties"("id", "kind");

-- CreateIndex
CREATE INDEX "master_versions_companyId_status_idx" ON "master_versions"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "master_versions_companyId_recordKey_version_key" ON "master_versions"("companyId", "recordKey", "version");

-- AddForeignKey
ALTER TABLE "company_access" ADD CONSTRAINT "company_access_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_access" ADD CONSTRAINT "company_access_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_years" ADD CONSTRAINT "financial_years_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_versions" ADD CONSTRAINT "master_versions_proposedBy_fkey" FOREIGN KEY ("proposedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_versions" ADD CONSTRAINT "master_versions_verifiedBy_fkey" FOREIGN KEY ("verifiedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_versions" ADD CONSTRAINT "master_versions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_versions" ADD CONSTRAINT "master_versions_partyId_kind_fkey" FOREIGN KEY ("partyId", "kind") REFERENCES "parties"("id", "kind") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_versions" ADD CONSTRAINT "master_versions_documentId_companyId_fkey" FOREIGN KEY ("documentId", "companyId") REFERENCES "documents"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE parties ADD CHECK (kind IN ('director','auditor'));
ALTER TABLE master_versions
 ADD CHECK (("partyId" IS NULL AND kind='company') OR ("partyId" IS NOT NULL AND kind IN ('director','auditor'))),
 ADD CHECK ("effectiveTo" IS NULL OR "effectiveTo">="effectiveFrom"),
 ADD CHECK ((status='pending' AND "verifiedBy" IS NULL AND "verifiedAt" IS NULL)
 OR (status IN ('verified','superseded','rejected') AND "verifiedBy" IS NOT NULL AND "verifiedAt" IS NOT NULL));
CREATE UNIQUE INDEX one_active_master ON master_versions ("companyId","recordKey",status)
 WHERE status IN ('pending','verified');
ALTER TABLE financial_years ADD CHECK ("start" <= "end" AND label=to_char("start",'YYYY')||'-'||to_char("end",'YY'));
-- DIR-12 event labels are not annual filing periods.
INSERT INTO financial_years ("companyId",label,"start","end")
 SELECT DISTINCT company_id,financial_year,make_date(left(financial_year,4)::int,4,1),
 make_date(left(financial_year,4)::int+1,3,31) FROM filings
 WHERE form_type='AOC-4' AND financial_year ~ '^[1-9][0-9]{3}-[0-9]{2}$'
 AND right(financial_year,2)=right((left(financial_year,4)::int+1)::text,2);
INSERT INTO company_access ("companyId","userId")
 SELECT c.id,u.id FROM companies c CROSS JOIN users u
 WHERE u.role='ca_partner' AND u.is_active AND u.id<>'00000000-0000-4000-8000-000000000001';
