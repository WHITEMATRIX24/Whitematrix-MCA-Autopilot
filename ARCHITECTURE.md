# Architecture

MCA Autopilot turns a company's year-end documents into an AOC-4 filing that an employee checks, a CA approves and a Chrome extension types into the MCA portal. A person still signs in to MCA, attaches files, signs and submits.

```mermaid
flowchart LR
  subgraph Browser
    E[Employee pages]
    C[CA pages]
    X[Chrome extension]
  end
  subgraph This computer
    S[Express server<br/>:4000/api/v1]
    V[ClamAV scan]
    J[Document worker]
    P[Python reader]
    D[(PostgreSQL)]
    F[(Uploaded files)]
  end
  M[MCA portal form]
  E --> S
  C --> S
  X -- approved filing --> S
  X -- fills empty boxes --> M
  S --> D
  S --> V --> F
  S --> J --> P
  J --> D
```

## Parts

| Folder | What it does | Start reading at |
| --- | --- | --- |
| `frontend/` | React website: one login, an employee side and a CA side | `src/App.tsx`, `src/routes.ts` |
| `server/` | Express API, sign-in, uploads, scanning, text reading, mapping, checks, approvals | `src/app.ts` |
| `backend/` | Python program the server starts once per document to read tables and statements | `app/pipeline/evidence.py` |
| `extension/` | Chrome extension that fills the open part of AOC-4 | `src/popup/App.tsx`, `src/content/aoc4.ts` |
| `packages/schemas/` | Form fields and validation shared by the other three | `src/index.ts` |
| `scripts/` | `start.sh`, `setup-env.mjs`, `run-pilot.sh`, `test-all.mjs`. Account commands are in `server/scripts/` | |

## Ways to run it

| Command | Data | Address |
| --- | --- | --- |
| `npm start` | The real app. Private PostgreSQL and uploads in `.mca-data/` | http://localhost:5173, API on port 4000 |
| `npm --workspace=@mca-autopilot/frontend run dev:sample` | Made-up data inside the browser, no server | http://localhost:5173 |
| `npm run pilot` | Older one-person demo with made-up data in `.mca-pilot/` | http://127.0.0.1:4188 |

The extension talks only to the real app.

## From document to portal

1. **Upload.** `POST /companies/:id/documents` checks the file type, stores it in quarantine and scans it with ClamAV. Only a clean file is read.
2. **Read.** `services/jobWorker.ts` takes the text from the PDF, Word, Excel or CSV file, or uses OCR on a scan (`pipeline/ocrService.ts`, `pipeline/office.ts`). `pipeline/documentExtractor.ts` finds labelled values. `pipeline/python.ts` starts the Python reader for statement tables. Interrupted jobs resume when the server starts.
3. **Map.** `services/aocMappingEngine.ts` places each value in one of the 564 AOC-4 fields (`backend/app/pipeline/aoc_inventory.json`) with its source. Documents that disagree become a conflict. The app never picks a side.
4. **Check.** `services/validationEngine.ts` and `services/crossDocumentIntelligence.ts` run exact arithmetic, date and consistency rules. `services/checks.ts` saves a numbered check after each upload, removal, field review or company profile change.
5. **Submit.** `POST /companies/:id/employee-approve-all` refuses a filing with blocking issues, then saves the full dataset with its hash.
6. **Approve.** `POST /companies/:id/ca-final-approve-all` checks the same dataset again and saves the final snapshot. The CA can return it with remarks instead.
7. **Fill.** The extension reads `GET /companies/:id/approved-filing-snapshot` and fills the open part of the form.

Filing status: `draft` → `in_review` → `awaiting_ca_approval` → `ready_for_filing`. The CA can send it to `returned_for_correction`. Any later change returns it to `in_review` and cancels both approvals. The old snapshots stay in the history.

## Who can do what

| | Employee (`ca_associate`) | CA (`ca_partner`) | `admin` | `reviewer` |
| --- | --- | --- | --- | --- |
| Employee side | Yes | Yes | Yes | No |
| CA side | No | Yes | Yes | No |
| Companies visible | Those shared with them | Those shared with them | All | Those shared with them (API only) |
| Upload, correct, submit | Yes | Yes | Yes | No |
| Accept a single value under Check details | Yes | Yes | No | No |
| Propose company profile changes | Yes | Yes | No | No |
| Verify company profile changes | No | Yes | No | No |
| Share a company, final approval | No | Yes | Yes | No |
| Approve, add, reset and block accounts | No | No | Yes | No |

- Whoever adds a company has access to it. Others are added under **Company profile > Company access**.
- Nobody can give final approval to a filing they submitted. The Submit page warns when nobody else could approve it.
- Removing a company hides it from everyone. Adding the same CIN again brings it back for an admin or anyone who had access.
- A company the person cannot see answers 404, the same as one that does not exist.
- The website hides what a role cannot use, but the server makes the decision on every request.

## Website pages

`frontend/src/routes.ts` is the only place that decides which page opens. An unknown address goes to the workspace's first page. A signed-out visitor goes to the matching login. An expired session returns to the login with a message.

| Address | Page |
| --- | --- |
| `/employee/login`, `/ca/login` | `LoginPage.tsx`, including Create Account |
| `/employee/dashboard` | `DashboardPage.tsx` |
| `/employee/companies` | `CompanyStartPage.tsx` |
| `/employee/accounts` | `AccountsPage.tsx`, administrators only |
| `/employee/company-profile` | `Master.tsx` |
| `/employee/company-facts` | `CompanyFactsPage.tsx` |
| `/employee/documents` | `CompanyDocumentsPage.tsx` |
| `/employee/extraction` | `ExtractionWorkspacePage.tsx` and `Checks.tsx` |
| `/employee/validation`, `/employee/submit` | `EmployeeReviewPage.tsx` |
| `/employee/coverage` | `CoverageDashboard.tsx` |
| `/ca/approvals`, `/ca/approvals/:filingId` | `CaApprovalsPage.tsx`, `CaFilingPage.tsx` |
| `/ca/history` | `CaHistoryPage.tsx` |

Server calls go through `frontend/src/api/client.ts`. In sample mode the same calls are answered by `api/sampleServer.ts`.

## API routes

All start with `/api/v1`. Every route except health, register and login needs a signed-in account. Routes for a company, filing or job also check access to that company (`middleware/access.ts`).

| Route | Used by | File |
| --- | --- | --- |
| `GET /health` | Website | `health.ts` |
| `POST /auth/login` | Website, extension | `auth.ts` |
| `GET /auth/setup` | Whether the next account becomes the administrator: only when there is none, and only for a browser on the server's own computer | `auth.ts` |
| `POST /auth/register` | Create Account. Makes the first administrator, or a request that waits for approval. `ALLOW_ACCOUNT_REQUESTS=false` closes it | `auth.ts` |
| `GET`, `POST /auth/accounts` and `POST /auth/accounts/:id/approve`, `/password`, `/active` | The Accounts page, administrators only | `auth.ts` |
| `GET /companies` | Website, extension | `companies.ts` |
| `POST /companies`, `POST /companies/:id/archive` | Select company | `companies.ts` |
| `GET`, `POST /companies/:id/master` | Company profile, financial years, sharing | `master.ts` |
| `GET`, `POST /companies/:id/documents` | Upload documents | `documents.ts` |
| `DELETE /companies/:id/documents/:docId`, `POST …/extract`, `GET …/pages`, `GET …/file` | Upload documents, Check details | `documents.ts` |
| `GET /jobs/:jobId` | Reading progress | `documents.ts` |
| `POST /aoc4/identify` | Pilot only: reads the company and year from an AOC-4 PDF | `documents.ts` |
| `GET /companies/:id/extraction-review` | Check details | `review.ts` |
| `POST /filings/:id/fields/:key/review`, `POST …/promote` | Check details | `review.ts` |
| `GET /companies/:id/facts` | Saved company details | `review.ts` |
| `GET /filings/:id/checks` | Automatic checks under Check details | `checks.ts` |
| `GET /companies/:id/aoc-coverage` | 564-field coverage | `coverage.ts` |
| `GET /companies/:id/aoc-mapping`, `GET …/aoc-validation`, `GET …/employee-approval-status` | Mapping and validation, Submit | `coverage.ts` |
| `PATCH /companies/:id/aoc-fields/:key/correct`, `POST …/employee-approve-all` | Mapping and validation, Submit | `coverage.ts` |
| `GET /ca-review/queue`, `GET /companies/:id/ca-review` | CA approvals, history. Both include what blocks approval now | `caApproval.ts` |
| `POST /companies/:id/ca-final-approve-all`, `POST …/ca-return-for-correction` | CA filing page | `caApproval.ts` |
| `GET /companies/:id/approved-filing-snapshot` | Extension | `caApproval.ts` |

## Errors

- Messages written for the user are sent as they are. Anything unexpected is logged in the terminal and answered with a short message (`middleware/errors.ts`).
- 401 means sign in again, and the website does so. 503 means the database is away, and nobody is signed out.

## Extension

The popup signs in with the same account as the website and keeps the session only until Chrome closes. It asks for a company and year, then sends the approved snapshot to the page script.

The page script (`content/aoc4.ts`) works only on MCA's AOC-4 form or the local copy in `test-form/`. It stops if the company or year on the form is different. It fills empty boxes only and reports what it could not fill. `content/aoc4-map.ts` links 390 of the 564 fields to the form. `content/aoc4-ids.ts` holds the names MCA gives those boxes after the page loads.

After changing the page script, raise the version in `public/manifest.json`, `popup/connection.ts`, `content/index.ts` and the two tests that check it. Otherwise Chrome can keep running the old script.

## Database

PostgreSQL through Prisma (`server/prisma/schema.prisma`).

| Tables | Hold |
| --- | --- |
| `users`, `company_access` | Accounts and who can see which company |
| `companies`, `financial_years`, `parties`, `master_versions` | Company profile, directors and auditors, with dated versions |
| `documents`, `processing_jobs`, `extraction_candidates` | Uploads, reading jobs and every value found with its source |
| `filings`, `filing_documents`, `filing_fields` | The filing and its current values |
| `filing_checks` | Check results and approval snapshots. Rows cannot be changed or deleted |
| `company_facts` | Approved details saved for later years |
| `audit_logs` | Who did what |

The server connects as `mca_runtime`, which cannot change the audit log or the table structure, and refuses to start with a stronger login. `npm start` applies migrations with the owner login first, then `server/scripts/runtime.sql` sets the limits.

## Limits that must stay

- Nothing in this project signs in to MCA, answers a CAPTCHA or OTP, uses a DSC, attaches files, presses Save or Submit, or hides from MCA's checks.
- The extension receives a filing only after final CA approval.
- Missing values stay missing. They are never turned into zero, No or Not applicable.
- Client documents are never sent to an AI service. The optional AI help sees only unrecognised row labels from the built-in sample documents.
- `.env` files, `.mca-data/`, `.mca-pilot/` and client documents never go to Git.
- One database serves one firm.

## Where to change things

| To change | Edit |
| --- | --- |
| Reading of a statement layout | `backend/app/pipeline/statements.py`, with a case in `backend/tests/test_statement_layouts.py` |
| Labels in letters and reports | `server/src/pipeline/documentExtractor.ts`, `annualExtraction.ts` |
| Which value goes in which field | `server/src/services/aocMappingEngine.ts` |
| A validation rule | `server/src/services/validationEngine.ts` |
| A page or its address | `frontend/src/routes.ts`, then the workspace that shows it |
| An MCA form box | `extension/src/content/aoc4-map.ts` |
| A server setting | `server/.env.example` lists them all |
| What submitting and approving compare | `server/src/services/filingContext.ts` |

`npm test` runs every suite that needs no database. `sh server/scripts/test-isolated.sh` runs the server suite on a temporary database, including the full approval flow. `node extension/tests/browser-smoke.mjs` fills a copy of the form with the built extension in a real browser.
