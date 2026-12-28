# Team working agreement

Use a **private** organization-owned GitHub repository. Grant access only to authorized WhiteMatrix project members. Keep the `main` branch stable; complete work in short branches and merge through reviewed pull requests.

## Start work

```bash
git switch main
git pull
git switch -c feature/short-task-name
```

Follow the README to generate your own environments. Coordinate schema changes with the project lead before generating new Prisma migrations.

## Before committing

- Build and test locally: `npm run build`, `npm run test:all`.
- Review the staged changes with `git diff --cached`. Never stage credentials, real CA company records, personal identifiers, client documents, screenshots, database dumps, API tokens or browser profiles.
- Use synthetic data in fixtures. Do not force-add ignored files. Request review before adding any new binary fixture.
- Do not commit `node_modules`, `dist`, cache, or uploads. Rebuild the extension locally.
- Keep changes small and avoid changes to unrelated modules.
- Do not bypass MCA login, CAPTCHA, OTP, DSC, or submission controls.

```bash
git add path/to/changed-file
git diff --cached
git commit -m "Describe the change"
git push -u origin feature/short-task-name
```

Open a PR to `main`, link the task, describe the change and provide test evidence. The project lead reviews the change before merging.

## Module ownership (suggested)
- Project lead: architecture, GitHub review, authorized MCA validation and integration.
- Developer 1: form schemas/validation and MCA field mappings.
- Developer 2: document processing/OCR and evidence extraction.
- Developer 3: dashboard, company management, review workflow.
- Developer 4: extension integration, mock tests and quality assurance.

Coordinate changes to shared schemas and API contracts before editing. Office configuration and passwords are supplied privately by an authorized administrator, never through GitHub.
