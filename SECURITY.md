# Security Policy

## Reporting a vulnerability

Please do not open a public issue for security vulnerabilities. Report them
privately through GitHub Security Advisories for this repository:

https://github.com/jefricodes/villa-booking-with-ai/security/advisories/new

Include steps to reproduce, affected endpoints or files, and any potential
impact. Security reports are handled on the `main` branch; please allow time
for a fix and coordinated disclosure.

## Supported versions

Only the latest commit on `main` is supported.

## Deployment checklist

- Configure `NUXT_ADMIN_EMAIL`, `NUXT_ADMIN_PASSWORD_HASH`, and a unique
  `NUXT_SESSION_SECRET` (at least 32 characters) as Cloudflare secrets.
- Apply D1 migrations remotely before deploying code that depends on them.
- Keep the admin backoffice disabled (HTTP 503) when secrets are missing or
  invalid; never add credential fallbacks in production.
- Keep rate limiting enabled on login, booking creation, payment, cancellation,
  and public reads.
- Review dependency updates from Dependabot and the CI dependency audit before
  merging to `main`.
