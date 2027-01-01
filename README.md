# WhiteMatrix MCA Autopilot

MCA Autopilot reads a company's year-end documents, prepares its AOC-4 filing for an employee to check and a CA to approve, and then fills the form on the MCA portal through a Chrome extension. You still sign in to MCA, attach, sign and submit yourself.

**[ARCHITECTURE.md](ARCHITECTURE.md)** explains how the parts connect, every page and API route, and who can do what. **[HANDOVER.md](HANDOVER.md)** covers running it day to day: accounts, backups, updates, problems and what is not finished.

## Repository

| Folder | Responsibility |
| --- | --- |
| `frontend/` | React + TypeScript/Vite site: one login, an employee workspace and a CA workspace |
| `server/` | Node.js + Express, Prisma, PostgreSQL, uploads, OCR, verification and API |
| `extension/` | Chrome extension that fills AOC-4 |
| `packages/schemas/` | Form fields and validation shared by the site, server and extension |
| `backend/` | Python reader for statements and tables, and the made-up sample documents |

## Employee and CA workspaces

### Set up once

Install Node.js (version in `.nvmrc`), PostgreSQL 16, Python 3.12 and ClamAV. Run `freshclam` once. Then, in this folder:

```bash
npm ci
```

```bash
python3.12 -m venv backend/.venv
```

```bash
backend/.venv/bin/python -m pip install -r backend/requirements-extraction.txt
```

### Start

```bash
npm start
```

This runs the database, the server and the site at http://localhost:5173 together. Ctrl+C stops all three. The first run writes `server/.env` with its own secret. The data stays on this computer in `.mca-data/`, which Git ignores. Back it up as described in [HANDOVER.md](HANDOVER.md).

1. While the app runs, create at least two accounts from a second terminal, because nobody can approve a filing they submitted. Each command asks for a password:

   ```bash
   npm --workspace=@mca-autopilot/server run provision:user -- ca@example.com ca_partner CA Name
   ```

   ```bash
   npm --workspace=@mca-autopilot/server run provision:user -- staff@example.com ca_associate Staff Name
   ```

2. Give both people access to the company. Whoever adds a company has access already. A CA with access, or an `admin`, adds others on the Employee side under **Company profile > Company access**.
3. The employee uploads the documents, checks the values and uses **Submit for CA approval**. The CA signs in on the CA side and approves or returns the filing. The Chrome extension can then fill it on the MCA portal.

Employees (`ca_associate`) open the Employee side only. CAs (`ca_partner`) and admins open both. A session lasts one hour. To set a new password or block someone who left, see [HANDOVER.md](HANDOVER.md).

Accounts can be PDF, Excel, Word or scans. Balance sheets and profit and loss statements need a heading with the year end, such as "As at 31st March, 2026". Where two documents disagree, the value waits for a person to choose. Revenue and inventory changes are entered by hand when the accounts show only a total, because the form asks for the split.

Uploads stay quarantined until ClamAV checks them. If ClamAV was installed after the first start, set `CLAMSCAN_PATH` in `server/.env` to the full path of `clamscan`.

**Create Account on the login page** is closed until you set `ALLOW_ACCOUNT_REQUESTS=true` in `server/.env` and restart. Each request then waits for an `admin`, who approves it on the Employee side under **Select company** after confirming who the person is. New accounts are employees. Without an admin account, use `npm --workspace=@mca-autopilot/server run account -- activate staff@example.com`.

**Sample data.** `npm --workspace=@mca-autopilot/frontend run dev:sample` needs no server and accepts any username and password. The browser answers every request from `frontend/src/api/sampleServer.ts` and keeps changes in its own storage. Clear the `mca-sample-v1` entry to start again. Never deploy a build made with `--mode sample`.

**Pilot.** `npm run pilot` opens an older one-person demo with made-up documents. See [AOC4_PILOT.md](AOC4_PILOT.md).

## Chrome extension

```bash
npm run build:extension
```

Go to `chrome://extensions`, enable Developer mode, click **Load unpacked**, select `extension/dist` and pin MCA Autopilot. Reload the extension after each build.

### Fill AOC-4 on the MCA portal

1. In a normal Chrome window (extensions do not run in Guest windows), sign in to MCA, open the online AOC-4 form and choose the company.
2. Open the extension and sign in with your account on this server (`npm start`, port 4000; the pilot runs separately and is not connected to the extension). Choose the company and the financial year, then press **Fill this part**.
3. Work through the lists it shows, open the next part of the form and press **Fill this part** again.

It uses only filings with final CA approval and stops if the portal shows another company or year. It never changes a different value already on the portal, and never touches the login, CAPTCHA, OTP, DSC, attachments, declaration, Save or Submit. `extension/src/content/aoc4-map.ts` links 390 of the 564 fields to the form and says why the rest are entered by hand. If MCA changes the form, update that file.

To see how the portal reacts without an approved filing, run `npm --workspace=@mca-autopilot/extension run build:portal-test` and load `extension/portal-test/dist`. It fills random values in the open boxes, whatever company is on the form. Never save or submit them, and remove that extension afterwards.

Signed in on the portal, only boxes 6 and 7(a) to 7(d) have been tried, with random values. Every other part has been tested only on a copy of the form. On the first run, check every value, save, reopen the form and check again before using it for a client. Confirm with MCA that assisted filling is allowed.

## Build and test

```bash
npm run build
```

```bash
npm test
```

```bash
sh server/scripts/test-isolated.sh
```

```bash
node extension/tests/browser-smoke.mjs
```

`npm test` runs every suite that needs no database. The third command runs the server suite on a temporary database. The last one fills a copy of the form with the built extension in a real browser.

Use made-up documents in tests and never upload real client files to GitHub. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request and [OFFICE_DEPLOYMENT.md](OFFICE_DEPLOYMENT.md) before putting the app on a shared server.

## Security

`.env` files, uploads, exports, database dumps and build output stay on your computer. The app listens only on this computer. Never expose it to the internet as it is. A shared server needs HTTPS, its own database per firm and the checklist in [OFFICE_DEPLOYMENT.md](OFFICE_DEPLOYMENT.md).
