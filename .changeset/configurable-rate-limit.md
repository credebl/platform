---
'api-gateway': minor
---

The API gateway rate limit is no longer hardcoded. Set `API_GATEWAY_RATE_LIMIT_PER_SECOND` to change how many requests per second one client IP may send, or to `0` to turn the limit off. The default stays 50.
