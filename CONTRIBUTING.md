# Contributing

## Local setup

```bash
npm install
npm run db:migrate:local
npm run dev
```

Copy `.dev.vars.example` to `.dev.vars` (Wrangler) and mirror the variables in
`.env` (Nuxt) for local development. Never commit real credentials.

## Checks

Run the same checks as CI before opening a pull request:

```bash
npm test
npm run typecheck
npm run build
npm audit --omit=dev --audit-level=high
```

## Pull requests

- Keep changes focused and include tests for behavior changes.
- Do not edit migrations that have already been applied; add a new numbered
  migration instead.
- Do not weaken authentication, booking overlap guards, guest-data
  sanitization, or rate limiting.
- Update `README.md` or `AGENTS.md` when behavior, configuration, or migration
  steps change.
