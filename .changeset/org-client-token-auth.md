---
'api-gateway': patch
---

Accept organisation client-credentials tokens again. Since v2.3.2 the API gateway answered them with 401, because Keycloak puts neither `aud` nor `sid` in them. Existing organisation clients and secrets keep working with no upgrade step in a standard realm. If you removed the `profile` default client scope from organisation clients, add it back: the gateway needs the `preferred_username` claim it supplies.
