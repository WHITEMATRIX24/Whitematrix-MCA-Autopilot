# AOC-4 preparation pilot

This local pilot starts with one fictitious company for FY 2025-26 and supports adding companies and documents. The sample is generated locally from invented values, with no client originals. Treat the checks as prototype rules. A successful review does not establish completeness for MCA filing.

## Run locally

Use Node from .nvmrc, Python 3.12, npm and PostgreSQL 16 command line tools on macOS or Linux. Run as a regular user from the repository root.

```sh
npm ci
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-extraction.txt
sh scripts/run-pilot.sh
```

Open `.mca-pilot/Open MCA.html` in a browser on this Mac. The private launcher contains a new random key on each server start. Do not share this file. Close the tab to end its session. A single local operator acts under the pilot partner account. This is a development workspace with simulated approvals. Keep confidential files on a trusted encrypted device. No account registration is needed.

Select **Upload AOC-4 PDF**, review the suggested identity and year, then confirm the destination. The first scan and extraction are in memory. Confirmation saves the company and uploads the original. Alternatively use **Add Company**, choose a year and upload supporting files. In **Review fields**, select a field for its source page and **Edit details** for corrections and comparisons. Amber bands indicate approximate source rows. Some fields depend on several rows.

The launcher starts a socket-only cluster inside the private .mca-pilot directory and a loopback web server. Use Ctrl+C to stop. Run the last command again to resume the same data. The launcher initializes an empty pilot once. Future schema changes require a separate migration plan for an existing pilot.

Never serve this repository as a static directory. The ignored pilot folder and backups contain private files. Do not commit or share either directory. No client database migration is needed to run the pilot.

## Review the sample

1. Open Company profile. Inspect the profile, director, auditor, effective dates and history. Initial master verification is simulated using the synthetic CA partner. Select the year to see all five original documents.
2. Open Review fields and compare the suggestions with original pages. Resolve conflicts, check uncertain values and save any corrections. The system checks the filing again after changes.
3. Review the complete revision, including reused company details. A CA partner can approve the whole preparation package once when automated checks pass. The same partner may review and approve. This is a pilot with a simulated CA identity.
4. Download the approved JSON. Change total assets to 12500000.01. The balance check fails, approval is invalidated, and the old snapshot remains downloadable. Restore 12500000 and explicitly approve again.

## Implementation boundaries

- React calls Express. Prisma owns schema changes. The API uses a separate runtime role. The master stores party identities and effective-dated appointment versions, with per-company access. Admins have firm-wide access. PostgreSQL RLS is not enabled.
- Only AOC-4 is open for new filing data. Legacy forms and the extension remain in source. No portal connection or submission occurs.
- Node handles PDF.js, Tesseract OCR and existing parsers. A short-lived Python subprocess reads documents or page text from stdin and returns structured evidence. The prototype uses labelled lines, labelled Word tables, cached Excel formulas and explicit FY headings. Complex workbooks, mixed scans within one page, free-form reports and multiple signatories need further testing. Prior-year columns are excluded from current figures. The template assumes April–March periods and three expense categories covering all pretax expenses.
- Generated sample checksums use a synthetic scan exception. All other uploads require clamscan on PATH and current signatures. If using the private signature directory, regularly run `freshclam --config-file="$PWD/.mca-pilot/freshclam.conf"` to update it. Unknown or failed scan results block extraction and downloads. Files are scoped by company and period, with local access restrictions. Encrypted deployment storage, retention, resilient background jobs, independent security review and full form coverage remain outstanding.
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
