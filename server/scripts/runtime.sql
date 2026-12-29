-- Run as the database owner with psql -v runtime=NAME, after migrations.
-- The runtime login must be a separate non-owner without inherited privileges.
GRANT USAGE ON SCHEMA public TO :"runtime";
GRANT SELECT ON ALL TABLES IN SCHEMA public TO :"runtime";
GRANT INSERT ON audit_logs, financial_years, parties, company_access TO :"runtime";
GRANT DELETE ON company_access TO :"runtime";
GRANT INSERT, UPDATE ON companies, documents, filings, filing_documents, processing_jobs,
 extraction_candidates, filing_fields, company_facts, users TO :"runtime";
GRANT INSERT, UPDATE(status, "verifiedAt", "verifiedBy") ON master_versions TO :"runtime";
GRANT INSERT ON filing_checks TO :"runtime";
