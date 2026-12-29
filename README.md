# WhiteMatrix MCA Autopilot

The active prototype prepares AOC-4 data for CA review using a synthetic five-document package. Start with **[AOC-4 pilot setup and verification](AOC4_PILOT.md)**. The pilot runs independently of client databases and has no MCA portal integration.

## Repository

| Folder | Responsibility |
| --- | --- |
| `frontend/` | React + TypeScript/Vite CA dashboard |
| `server/` | Node.js + Express, Prisma, PostgreSQL, uploads, OCR, verification and API |
| `extension/` | Chrome Manifest V3 popup and visible-field autofill |
| `packages/schemas/` | Versioned filing DTOs, validation and form mappings |
| `backend/` | Python extraction subprocess, synthetic document generator and legacy FastAPI scaffold |
| `automation/` | Legacy automation notes |

## Historical multi-form development notes

The following instructions describe the legacy baseline. The demo token, extension workflow and old startup commands are inactive for the current pilot. Use the guide above.

<details>
<summary>Earlier setup and deployment reference</summary>

## First-time setup for team developers

Install Git, Node.js 26.15.0 (the version verified on the lead developer's Mac), npm, and PostgreSQL 16 or Docker. Use a **new, local, synthetic-only database**. Do not use another developer’s database credentials or a client database.

From the cloned repository, run:

```bash
npm ci
npm run setup:env
npm run build:schemas
npm run db:generate
```

The environment setup creates private `.env` and `server/.env` files with unique local credentials. It refuses to overwrite either file. The optional frontend and extension templates already match the default API URL; they contain no secrets.

### Start your own database

Option A (Docker, convenient for new developers):

```bash
docker compose up -d db
docker compose ps
```

Wait for the database to report healthy. If PostgreSQL is installed natively, instead create a local role and database named `mca_autopilot_dev` with the user/password from your generated root `.env` file, and ensure `server/.env` points to that empty database. Never expose development PostgreSQL to other networks.

For a **fresh developer database only**:

```bash
npm run db:migrate
npm run db:seed:dev
```

The seed is restricted to the dedicated local development database and creates only synthetic records. It does not overwrite existing rows. Never migrate or reset an existing developer/client database just to follow these instructions. The lead developer’s original `roc_assistant` database has an unrecorded migration history and needs a separate reviewed baseline plan.

### Run the local AOC-4 pilot

With Node, Python 3.12 and PostgreSQL CLI tools installed, run `npm run pilot` from the repository root. It opens the React app with a local session and sample data. See [AOC4_PILOT.md](AOC4_PILOT.md) for details.

### Run the standard app with sign-in

Open two terminals at the repository root:

```bash
npm run dev:server
```

```bash
npm run dev:frontend
```

- Dashboard: http://localhost:5173
- API health: http://localhost:4000/api/v1/health

### Load the Chrome extension

```bash
npm run build:extension
```

Go to `chrome://extensions`, enable Developer mode, click **Load unpacked**, select `extension/dist` and pin MCA Autopilot. Reload the extension after each build.

For local mock-form testing only, optionally set `USE_SYNTHETIC_POC_DATA=true` in your own `server/.env`, restart the server, and use the mock DIR-12 form served over localhost. Sample payloads are blocked on live MCA. Restore `false` when working on the database-backed workflow.

### Build and test

```bash
npm run build
npm run test:all
```

Use synthetic documents and verify the local environment before running tests. Do not upload real CA client files to GitHub. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request and [OFFICE_DEPLOYMENT.md](OFFICE_DEPLOYMENT.md) for the separate deployment checklist.

## Security

Actual `.env` files, uploads, exports, database dumps and generated build files must stay local. The development POC token is only for loopback testing. Production requires HTTPS, real accounts, storage/scanning and authorization review, migration planning and office-specific configuration. Never expose the development backend directly to the internet.

### Account requests (single-firm deployment)

Registration is disabled by default. Enable ALLOW_ACCOUNT_REQUESTS only for a controlled firm environment. New accounts are inactive CA associates; verify the applicant's identity and firm membership independently before an authorized database operator activates the account. Public multi-firm registration is not supported. For local authentication UI testing, use VITE_REQUIRE_LOGIN=true with the Vite development server; production requires HTTPS. The design-only preview remains available at /?auth=preview in local POC mode.

After independently verifying the applicant and confirming their membership in this firm's deployment, an authorized operator can activate an inactive associate with:
`npm --workspace=@mca-autopilot/server run approve:user -- staff@example.com --verified-firm-member`.
Do not activate accounts belonging to other firms. This command is not a substitute for identity verification.

### Authentication enforcement and tenant boundary
For controlled single-firm testing, set server REQUIRE_REAL_AUTH=true and frontend VITE_REQUIRE_LOGIN=true together. Provision an administrator first. Synthetic tokens are disabled in this mode and every protected request checks the active database account. Do not enable public multi-firm registration: the current database is single-firm. Separate deployments and databases are required until tenant-scoped authorization, storage and cross-tenant tests are implemented.

</details>
