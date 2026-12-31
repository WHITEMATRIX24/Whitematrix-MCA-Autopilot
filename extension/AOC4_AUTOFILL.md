# AOC-4 draft autofill

Both clients fetch the CA-approved snapshot from the workspace API immediately before filling. The draft must show a matching CIN and opening and closing dates. Use a real employee account with access to the filing and a separate CA account to approve it.

## Playwright

1. Install project dependencies and have Google Chrome installed.
2. Set `MCA_AUTOPILOT_API` to the trusted workspace URL ending in `/api/v1`. Supply a short-lived employee API access token as `MCA_AUTOPILOT_TOKEN` through your local secret environment. Avoid putting tokens in Git, command arguments, or chat.
3. Run `npm run aoc4:fill -w extension -- COMPANY_ID YYYY-YY`.
4. Sign in to MCA in the Chrome window that opens. Navigate to the AOC-4 draft manually and confirm its CIN and financial period. Return to the terminal and press Enter.
5. Review the result in the terminal and the populated draft in Chrome. Signing and submission are manual. Closing the runner closes its temporary browser session.

If the portal returns to Home, reopen the draft manually and check the session before retrying. Review any fields already written before the redirect.

## Chrome extension

1. Set `VITE_API_BASE` in the extension environment to your workspace's HTTPS API and run `npm run build -w extension -- --mode office`.
2. In `chrome://extensions`, load or reload `extension/dist`.
3. Open the signed-in AOC-4 draft in your normal Chrome tab. In the popup, connect to the workspace, select the company and year, and click **Autofill approved AOC-4**. The extension fills mapped fields and clicks each verified draft Save after checking the approval and draft identity. Keep the popup open as MCA unlocks the next section.
4. Upload attachments in MCA. Reopen autofill for any supported declaration fields once they are available. Review the draft, then handle signing and final submission manually.

## Coverage and testing

The initial mapping covers company email, board approval date, nature of statements, AGM held/date/due date/extension, consolidated statements required, and current-year total assets and total equity and liabilities. The helper requires unique visible labels and handles standard HTML text/number/date inputs, native selects, and native radio groups with accessible group labels. It preserves existing differing values for review. Unmapped and unsupported controls remain manual.

The signed-in MCA DOM still needs verification. The two browser tests use a local HTML fixture:

- `npm run aoc4:test -w extension` checks active approval, draft identity, conditional fields, dates, amounts, dropdowns, Yes/No controls, existing values, and stopping after a redirect.
- `npm run build -w extension` followed by `node extension/tests/browser-smoke.mjs` tests the loaded Chrome extension with both local forms.
