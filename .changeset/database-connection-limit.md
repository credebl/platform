---
'api-gateway': patch
---

Document how many Postgres connections the platform opens and how to cap them. `.env.demo` now sets `connection_limit=3` in `POOL_DATABASE_URL`, and `docs/database-connections.md` gives the sizing rule. Without a limit each Prisma client opens up to `2 x CPUs + 1` connections, so a deployment on a host with many CPUs and no container CPU limits could exceed Postgres's default `max_connections` of 100 and fail with `too many clients already`. Existing deployments are unchanged until they add `connection_limit` to their own `POOL_DATABASE_URL`; do not add it to `DATABASE_URL`, because the seed scripts pass that URL to `psql`, which rejects it.

Deleting an organization, or all of its issuance or verification records, now runs every query of the transaction on the transaction's own connection. Before, each delete needed a second connection, so several at once could block each other and time out when the pool was small, and an organization delete that failed partway kept its schema and credential definition changes.
