# MCA Autopilot — office deployment checklist

The local extension automatically uses http://localhost:4000/api/v1. No API URL is entered by staff.

## Office build
Each customer firm currently requires its own isolated deployment/database. The current schema does not implement multi-tenant firm isolation.
Do **not** expose the development server externally.

1. Choose a hosting provider and an HTTPS domain for the office deployment.
2. Configure a dedicated PostgreSQL database, document storage, backup/restore, production JWT secret, restricted CORS, real malware scanning and HTTPS reverse proxy.
3. Review and apply migrations only against the intended database.
4. Create the administrator privately, because a hosted site never offers it. Add everyone else on the website under Accounts. In server/ run:
   npm run provision:user -- admin@example.com admin Full Name
   The password is entered in the terminal without echo; there is no default account.
5. Build the extension from extension/ with:
   VITE_API_BASE=https://YOUR-OFFICE-DOMAIN/api/v1 npm run build -- --mode office
   The build grants host permission to that API and MCA only, never local test pages.
6. Build the web frontend with the same VITE_API_BASE. Confirm the sign-in/role and access-control behavior, validate document processing and conduct a security review before use with real client data.
7. In `server/.env` set `NODE_ENV=production`, `CORS_ORIGINS` to the website address plus `chrome-extension://EXTENSION-ID` (shown at `chrome://extensions`), and `TRUST_PROXY=true` only when exactly one reverse proxy sits in front. Without it, all staff share one sign-in limit.
8. Serve `frontend/dist` as static files and answer unknown paths with `index.html`. Forward `/api/v1` to the server.
9. Reload the compiled extension in Chrome and verify authorized live MCA form compatibility. Review all populated fields manually.

None of this has been done yet: there is no hosted copy, domain or distributed extension.
