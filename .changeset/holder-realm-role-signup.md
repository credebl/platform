---
'api-gateway': patch
---

Sign-up now fails with a clear error when the Keycloak realm has no `holder` role, instead of failing later with an unclear one. An unreachable Keycloak is reported as a connection error, not as a missing role.
