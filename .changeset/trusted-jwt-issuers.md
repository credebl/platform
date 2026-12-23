---
"api-gateway": minor
---

Pin JWT signing-key discovery and signature verification to trusted Keycloak issuers for both regular and mobile authentication. Audience validation is outside this change.

Before upgrading, compare the issuer claim (`iss`) of tokens used by Studio and the mobile client with the gateway configuration. Set `JWT_TRUSTED_ISSUERS` in the gateway environment (the Compose env file or your Helm deployment environment) to the comma-separated public realm URLs. Each URL must be reachable by the gateway for JWKS discovery. Use the canonical lowercase hostname and preserve the realm path and case. A single trailing slash is also accepted.

When the list is empty, the gateway derives a single issuer from `KEYCLOAK_DOMAIN` and `KEYCLOAK_REALM`. If the domain is an internal service address, configure the public issuer explicitly. HTTPS is required except on loopback. Missing or invalid configuration prevents startup.
