---
'api-gateway': patch
---

Trim leading and trailing whitespace from environment variable values at service startup and after secrets are loaded from OpenBao. Values set by container platforms (ECS, Kubernetes, `docker -e`) are not trimmed the way `.env` values are, so a stray space could break SMTP, Keycloak, `DATABASE_URL`, `NATS_URL` and `EMAIL_PROVIDER`. `CRYPTO_PRIVATE_KEY` and `SMTP_PASS` are left unchanged, since whitespace in them may be significant.
