# Changelog

## 0.3.0 — 2026-12-22

- CasaOS deployment on host port 18770 with local image, AppData bind mount,
  healthcheck, resource limits and non-root runtime.
- SSRF protection for user-supplied targets and redirects, optional access
  token, Origin checks and API rate limits.
- Upload and response-size limits, SMTP injection fixes, CSV formula escaping
  and safer history validation/retention.
- Faster username checks with bounded concurrency and TTL cache; cached
  OpenSky states; bounded response reads.
- Removed Prisma and unused template dependencies/UI; history now uses
  Node's built-in SQLite with WAL.
- Tool search, deep links by URL hash, health endpoint, tests and CI.
