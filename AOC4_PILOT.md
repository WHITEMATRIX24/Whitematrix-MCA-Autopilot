# AOC-4 preparation pilot

This local pilot starts with one fictitious company for FY 2025-26 and supports adding companies and documents. The sample is generated locally from invented values, with no client originals. Treat the checks as prototype rules. A successful review does not establish completeness for MCA filing.

## Run locally

Install the Node version in `.nvmrc`, Python 3.12 and PostgreSQL CLI tools on macOS or Linux. Run from the repository root.

```sh
npm run pilot
```

The first run installs the project dependencies and creates a local PostgreSQL database with sample data. The command opens the React app at http://127.0.0.1:4188 and shows the login page. Any username and password open the local pilot session. Choose Employee or CA to use separate local identities. The launcher backs up the database before adding the Employee identity on an existing pilot. To start from a terminal without opening a browser, use `npm run pilot -- --no-open`. Stop the pilot with Ctrl+C.

Select **Upload AOC-4 PDF**, review the suggested identity and year, then confirm the destination. The first scan and extraction are in memory. Confirmation saves the company and uploads the original. Alternatively use **Add Company**, choose a year and upload supporting files. In **Review fields**, select a field for its source page and **Edit details** for corrections and comparisons. Amber bands indicate approximate source rows. Some fields depend on several rows.

The launcher starts a socket-only cluster inside the private .mca-pilot directory and a loopback web server. Use Ctrl+C to stop. Run the last command again to resume the same data. The launcher initializes an empty pilot once. Future schema changes require a separate migration plan for an existing pilot.

Never serve this repository as a static directory. The ignored pilot folder and backups contain private files. Do not commit or share either directory. No client database migration is needed to run the pilot.

## Review the sample

1. Open Company profile. Inspect the profile, director, auditor, effective dates and history. Initial master verification is simulated using the synthetic CA partner. Select the year to see all five original documents.
2. Open Review fields and compare the suggestions with original pages. Resolve conflicts, check uncertain values and save any corrections. The system checks the filing again after changes.
3. Review the complete revision in **Review filing**, including reused company details. Submit it for CA approval, then open the CA workspace to approve the filing. A submission recorded under the old single pilot identity may need to be returned for correction and sent again from the Employee workspace.
4. To check invalidation, start from an approved filing. Change total assets to 12500000.01. The balance check fails and the current approval is invalidated. Restore 12500000 and explicitly approve again.

For a real CA-approved filing, open **Review filing → CA-approved filing → Open MCA for autofill** as the employee. Sign in and open the matching draft in the new Chrome window, then return to the dashboard and click **Fill open MCA draft**. Review the populated and skipped fields. Signing and submission are manual. The Chrome extension remains an alternative for the regular browser tab. See [AOC-4 autofill setup](extension/AOC4_AUTOFILL.md).

## Implementation boundaries

- React calls Express. Prisma owns schema changes. The API uses a separate runtime role. The master stores party identities and effective-dated appointment versions, with per-company access. Admins have firm-wide access. PostgreSQL RLS is not enabled.
- Only AOC-4 is open for new filing data. The local pilot opens MCA only after the employee requests autofill on a real CA-approved filing. Initial control mappings have local browser coverage and need signed-in portal verification. The pilot identities and their shared company access are for the private loopback launcher.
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
(cd backend && .venv/bin/python -m unittest)
```

The standard run skips database integration. The isolated run applies all migrations to an empty disposable socket-only cluster, including the five-document test. For any future real deployment, take and verify a new backup first. Rehearse on a restore, inspect existing migration history and grant a separate non-owner login only the privileges in server/scripts/runtime.sql. Existing DIR-12 documents keep their original keys and have no invented reporting period. The original demo identity is excluded from grants. Provision a real partner and assign access before switching deployments.
