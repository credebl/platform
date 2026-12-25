---
'api-gateway': patch
---

Accept organisation client-credentials tokens again. Since v2.3.2 the API gateway answered them with 401, because Keycloak puts neither `aud` nor `sid` in them. No upgrade step is needed: existing organisation clients and secrets keep working.
