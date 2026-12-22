---
'api-gateway': minor
---

The API gateway can now count the real client IP behind a load balancer. Set `API_GATEWAY_TRUST_PROXY` to the number of proxies in front of the gateway, or to their addresses or subnets. The rate limit then applies to each client instead of to all users together, and the sign-in session records the same IP. Without the variable no proxy is trusted, as before. IPv6 clients no longer share one rate limit: each /64 network has its own.
