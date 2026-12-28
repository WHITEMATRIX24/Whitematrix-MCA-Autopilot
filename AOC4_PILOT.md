# AOC-4 preparation pilot

This branch uses one fictitious company for FY 2025-26. The sample is generated locally from invented values, with no client originals. Treat the checks as prototype rules. A successful review does not establish completeness for MCA filing.

## Run locally

Use Node from .nvmrc, Python 3.12, npm and PostgreSQL 16 command line tools on macOS or Linux. Run as a regular user from the repository root.

```sh
npm ci
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-extraction.txt
sh scripts/run-pilot.sh
```

Open [the local pilot](http://127.0.0.1:4188). The first two lines of the private file `.mca-pilot/login.txt` are the synthetic email and password. The launcher starts a socket-only cluster inside the private .mca-pilot directory and a loopback web server. Use Ctrl+C to stop. Run the last command again to resume the same data. The launcher initializes an empty pilot once. Future schema changes require a separate migration plan for an existing pilot.

Never serve this repository as a static directory. The ignored pilot folder and backups contain private files. Do not commit or share either directory. No client database migration is needed to run the pilot.

## Review the sample

1. Open Company master. Inspect the profile, director, auditor, effective dates and history. Initial master verification is simulated using the synthetic CA partner. Select the year to see all five original documents.
2. Open Check details. The top section lists automated issues and pending fields. Expand the package to see master values and their source. Use the evidence for each field before confirming it. The sample includes a scan on page 2 of statements.pdf and both current and comparative columns in accounts.xlsx.
3. Verify individual candidates or enter corrections. Optional blank fields do not count as extracted values. A CA partner can approve only the current revision with no pending values or blocking errors. The same partner may review and approve. No four-eyes policy is enforced.
4. Download the approved JSON. Change total assets to 12500000.01. The balance check fails, approval is invalidated, and the old snapshot remains downloadable. Restore 12500000 and explicitly approve again.

## Implementation boundaries

- React calls Express. Prisma owns schema changes. The API uses a separate runtime role. The master stores party identities and effective-dated appointment versions, with per-company access. Admins have firm-wide access. PostgreSQL RLS is not enabled.
- Only AOC-4 is open for new filing data. Legacy forms and the extension remain in source. No portal connection or submission occurs.
- Node handles PDF.js, Tesseract OCR and existing parsers. A short-lived Python subprocess reads documents or page text from stdin and returns structured evidence. The prototype uses labelled lines, labelled Word tables, cached Excel formulas and explicit FY headings. Complex workbooks, mixed scans within one page, free-form reports and multiple signatories need further testing. Prior-year columns are excluded from current figures. The template assumes April–March periods and three expense categories covering all pretax expenses.
- The pilot permits only generated sample checksums through the synthetic scan exception. This is not antivirus certification. Other deployments require CLAMSCAN_PATH pointing to a configured clamscan binary. Unknown or failed scan results block extraction and downloads. Files are scoped by company and period, with local access restrictions. Encrypted deployment storage, retention, resilient background jobs, independent security review and full form coverage remain outstanding.
- The centralized OpenAI gateway is off in the launcher. For a separately authorized test deployment, ENABLE_LABEL_MAPPING=true, OPENAI_API_KEY and optionally OPENAI_MODEL enable mapping of unrecognized numeric Excel row labels with explicit periods. Only labels are sent. Labels themselves may contain sensitive information. The response is restricted to known metrics and indexes into local evidence. Unmapped rows remain available for manual review in the source and their locations are recorded in the job summary. No live provider was used for the baseline tests.
- Company-level locks serialize changes. Each field decision, extraction, upload, document removal, relevant master verification and fact promotion recomputes the filing check and supersedes any active approval. Approval repeats the checks using the current revision. A trigger protects historical checks from row updates and deletes. Use the application for all modifications. Out-of-band SQL changes do not run application validation.

## Verification

```sh
npm run db:generate
npm run build
npm run test:all
sh server/scripts/test-isolated.sh
(cd backend && .venv/bin/python -m unittest tests.test_evidence)
```

The standard run skips database integration. The isolated run applies all migrations to an empty disposable socket-only cluster, including the five-document test. For any future real deployment, take and verify a new backup first. Rehearse on a restore, inspect existing migration history and grant a separate non-owner login only the privileges in server/scripts/runtime.sql. Existing DIR-12 documents keep their original keys and have no invented reporting period. The original demo identity is excluded from grants. Provision a real partner and assign access before switching deployments.
