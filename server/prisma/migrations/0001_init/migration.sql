-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "user_role_enum" AS ENUM ('admin', 'ca_partner', 'ca_associate', 'reviewer');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('pending', 'clean', 'infected', 'error');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('queued', 'running', 'completed', 'failed', 'dead_letter');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "full_name" VARCHAR(255) NOT NULL,
    "hashed_password" VARCHAR(255) NOT NULL,
    "role" "user_role_enum" NOT NULL DEFAULT 'ca_associate',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_email" VARCHAR(255),
    "action" VARCHAR(100) NOT NULL,
    "resource_type" VARCHAR(100) NOT NULL,
    "resource_id" VARCHAR(100),
    "ip_address" VARCHAR(64),
    "details" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "cin" VARCHAR(21) NOT NULL,
    "pan" VARCHAR(10),
    "company_type" VARCHAR(64) NOT NULL DEFAULT 'Private Limited',
    "incorporation_date" DATE,
    "financial_year_end" VARCHAR(16) NOT NULL DEFAULT '03-31',
    "registered_address" TEXT,
    "archived_at" TIMESTAMPTZ,
    "archived_by_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "uploaded_by_id" UUID,
    "filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(128) NOT NULL,
    "file_type" VARCHAR(16) NOT NULL,
    "doc_type" VARCHAR(64) NOT NULL DEFAULT 'unclassified',
    "classification_confidence" DOUBLE PRECISION,
    "storage_key" VARCHAR(512) NOT NULL,
    "sha256_checksum" VARCHAR(64) NOT NULL,
    "file_size_bytes" BIGINT NOT NULL,
    "page_count" INTEGER,
    "scan_status" "ScanStatus" NOT NULL DEFAULT 'pending',
    "scan_details" JSONB,
    "processing_status" VARCHAR(32) NOT NULL DEFAULT 'uploaded',
    "ocr_metadata" JSONB,
    "archived_at" TIMESTAMPTZ,
    "archived_by_id" UUID,
    "uploaded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "filings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "form_type" VARCHAR(32) NOT NULL,
    "form_version" VARCHAR(32) NOT NULL,
    "financial_year" VARCHAR(16) NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'draft',
    "completeness_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ,
    "archived_by_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "filings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "filing_documents" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "filing_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "document_role" VARCHAR(64) NOT NULL,
    "linked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "filing_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extraction_candidates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "filing_id" UUID NOT NULL,
    "document_id" UUID,
    "job_id" UUID,
    "field_key" VARCHAR(128) NOT NULL,
    "extracted_value" TEXT,
    "confidence_score" DOUBLE PRECISION,
    "source_page" INTEGER,
    "source_reference" JSONB,
    "candidate_status" VARCHAR(32) NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extraction_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "filing_fields" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "filing_id" UUID NOT NULL,
    "field_key" VARCHAR(128) NOT NULL,
    "field_label" VARCHAR(255) NOT NULL,
    "section" VARCHAR(128) NOT NULL DEFAULT 'General',
    "data_type" VARCHAR(32) NOT NULL DEFAULT 'string',
    "verified_value" TEXT,
    "selected_candidate_id" UUID,
    "source_company_fact_id" UUID,
    "validation_status" VARCHAR(32) NOT NULL DEFAULT 'pending',
    "validation_message" TEXT,
    "conflict_summary" JSONB,
    "review_status" VARCHAR(32) NOT NULL DEFAULT 'pending',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ,

    CONSTRAINT "filing_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_facts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "fact_key" VARCHAR(128) NOT NULL,
    "fact_value" JSONB NOT NULL,
    "financial_year" VARCHAR(16),
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMPTZ,
    "superseded_by_fact_id" UUID,
    "source_document_id" UUID,
    "source_page" INTEGER,
    "source_filing_id" UUID,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_facts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processing_jobs" (
    "id" UUID NOT NULL,
    "idempotency_key" VARCHAR(128) NOT NULL,
    "company_id" UUID NOT NULL,
    "document_id" UUID,
    "filing_id" UUID,
    "job_type" VARCHAR(64) NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'queued',
    "current_stage" VARCHAR(64),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "next_run_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_by" VARCHAR(128),
    "locked_at" TIMESTAMPTZ,
    "lease_expires_at" TIMESTAMPTZ,
    "payload" JSONB,
    "result_summary" JSONB,
    "error_message" TEXT,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processing_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_resource_type_resource_id_idx" ON "audit_logs"("resource_type", "resource_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "companies_cin_key" ON "companies"("cin");

-- CreateIndex
CREATE INDEX "companies_name_idx" ON "companies"("name");

-- CreateIndex
CREATE INDEX "companies_archived_at_idx" ON "companies"("archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "documents_storage_key_key" ON "documents"("storage_key");

-- CreateIndex
CREATE INDEX "documents_company_id_doc_type_idx" ON "documents"("company_id", "doc_type");

-- CreateIndex
CREATE INDEX "documents_processing_status_idx" ON "documents"("processing_status");

-- CreateIndex
CREATE INDEX "documents_archived_at_idx" ON "documents"("archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "documents_id_company_id_key" ON "documents"("id", "company_id");

-- CreateIndex
CREATE INDEX "filings_company_id_form_type_idx" ON "filings"("company_id", "form_type");

-- CreateIndex
CREATE INDEX "filings_status_idx" ON "filings"("status");

-- CreateIndex
CREATE INDEX "filings_archived_at_idx" ON "filings"("archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "filings_id_company_id_key" ON "filings"("id", "company_id");

-- CreateIndex
CREATE INDEX "filing_documents_company_id_idx" ON "filing_documents"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "filing_documents_filing_id_document_id_document_role_key" ON "filing_documents"("filing_id", "document_id", "document_role");

-- CreateIndex
CREATE INDEX "extraction_candidates_filing_id_field_key_idx" ON "extraction_candidates"("filing_id", "field_key");

-- CreateIndex
CREATE INDEX "extraction_candidates_company_id_idx" ON "extraction_candidates"("company_id");

-- CreateIndex
CREATE INDEX "extraction_candidates_document_id_idx" ON "extraction_candidates"("document_id");

-- CreateIndex
CREATE UNIQUE INDEX "extraction_candidates_id_filing_id_field_key_key" ON "extraction_candidates"("id", "filing_id", "field_key");

-- CreateIndex
CREATE UNIQUE INDEX "filing_fields_selected_candidate_id_key" ON "filing_fields"("selected_candidate_id");

-- CreateIndex
CREATE INDEX "filing_fields_company_id_idx" ON "filing_fields"("company_id");

-- CreateIndex
CREATE INDEX "filing_fields_validation_status_idx" ON "filing_fields"("validation_status");

-- CreateIndex
CREATE INDEX "filing_fields_review_status_idx" ON "filing_fields"("review_status");

-- CreateIndex
CREATE UNIQUE INDEX "filing_fields_filing_id_field_key_key" ON "filing_fields"("filing_id", "field_key");

-- CreateIndex
CREATE UNIQUE INDEX "filing_fields_selected_candidate_id_filing_id_field_key_key" ON "filing_fields"("selected_candidate_id", "filing_id", "field_key");

-- CreateIndex
CREATE INDEX "company_facts_company_id_fact_key_is_current_idx" ON "company_facts"("company_id", "fact_key", "is_current");

-- CreateIndex
CREATE UNIQUE INDEX "company_facts_id_company_id_key" ON "company_facts"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "processing_jobs_idempotency_key_key" ON "processing_jobs"("idempotency_key");

-- CreateIndex
CREATE INDEX "processing_jobs_status_next_run_at_idx" ON "processing_jobs"("status", "next_run_at");

-- CreateIndex
CREATE INDEX "processing_jobs_lease_expires_at_idx" ON "processing_jobs"("lease_expires_at");

-- CreateIndex
CREATE INDEX "processing_jobs_company_id_idx" ON "processing_jobs"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "processing_jobs_id_company_id_key" ON "processing_jobs"("id", "company_id");

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_archived_by_id_fkey" FOREIGN KEY ("archived_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_archived_by_id_fkey" FOREIGN KEY ("archived_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filings" ADD CONSTRAINT "filings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filings" ADD CONSTRAINT "filings_archived_by_id_fkey" FOREIGN KEY ("archived_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filing_documents" ADD CONSTRAINT "filing_documents_filing_id_company_id_fkey" FOREIGN KEY ("filing_id", "company_id") REFERENCES "filings"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filing_documents" ADD CONSTRAINT "filing_documents_document_id_company_id_fkey" FOREIGN KEY ("document_id", "company_id") REFERENCES "documents"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extraction_candidates" ADD CONSTRAINT "extraction_candidates_filing_id_company_id_fkey" FOREIGN KEY ("filing_id", "company_id") REFERENCES "filings"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extraction_candidates" ADD CONSTRAINT "extraction_candidates_document_id_company_id_fkey" FOREIGN KEY ("document_id", "company_id") REFERENCES "documents"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extraction_candidates" ADD CONSTRAINT "extraction_candidates_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "processing_jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filing_fields" ADD CONSTRAINT "filing_fields_filing_id_company_id_fkey" FOREIGN KEY ("filing_id", "company_id") REFERENCES "filings"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filing_fields" ADD CONSTRAINT "filing_fields_selected_candidate_id_filing_id_field_key_fkey" FOREIGN KEY ("selected_candidate_id", "filing_id", "field_key") REFERENCES "extraction_candidates"("id", "filing_id", "field_key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filing_fields" ADD CONSTRAINT "filing_fields_source_company_fact_id_company_id_fkey" FOREIGN KEY ("source_company_fact_id", "company_id") REFERENCES "company_facts"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filing_fields" ADD CONSTRAINT "filing_fields_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_facts" ADD CONSTRAINT "company_facts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_facts" ADD CONSTRAINT "company_facts_source_document_id_company_id_fkey" FOREIGN KEY ("source_document_id", "company_id") REFERENCES "documents"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_facts" ADD CONSTRAINT "company_facts_source_filing_id_company_id_fkey" FOREIGN KEY ("source_filing_id", "company_id") REFERENCES "filings"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_facts" ADD CONSTRAINT "company_facts_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_facts" ADD CONSTRAINT "company_facts_superseded_by_fact_id_company_id_fkey" FOREIGN KEY ("superseded_by_fact_id", "company_id") REFERENCES "company_facts"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_document_id_company_id_fkey" FOREIGN KEY ("document_id", "company_id") REFERENCES "documents"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_filing_id_company_id_fkey" FOREIGN KEY ("filing_id", "company_id") REFERENCES "filings"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Custom PostgreSQL 16 constraint: at most one current fact per (company_id, fact_key, financial_year),
-- treating NULL financial_year values as equal while preserving historical is_current = false rows.
CREATE UNIQUE INDEX "uq_company_facts_current"
ON "company_facts" ("company_id", "fact_key", "financial_year") NULLS NOT DISTINCT
WHERE "is_current" = true;
