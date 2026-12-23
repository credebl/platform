# Database connections

Every service that uses the database keeps its own pool of Postgres connections, and all of them share one Postgres.
If the pools together can grow past Postgres's `max_connections` (100 by default), requests fail under load with
`FATAL: sorry, too many clients already`.

## Recommended setting

Set `connection_limit` in `POOL_DATABASE_URL`:

```
POOL_DATABASE_URL="postgresql://user:password@host:5432/credebl?connection_limit=3"
DATABASE_URL="postgresql://user:password@host:5432/credebl"
```

If the URL already has parameters, add it with `&connection_limit=3`.

Three is what Prisma picks by itself for a container limited to one CPU. With one replica of each service it adds up to
69 connections, which fits the Postgres default. It takes effect when the service restarts.

Do not add it to `DATABASE_URL`. Migrations use that URL and do not need a limit, and the seed scripts pass it to
`psql`, which fails with `invalid URI query parameter: "connection_limit"`.

## How the pool is sized

Without `connection_limit`, Prisma allows `2 x CPUs + 1` connections per client. It counts the CPUs once, when the
service starts: the container's CPU limit if there is one, otherwise all CPUs of the host. On an 8-CPU host without
limits that is 17 connections per client. Connections open on demand, so the problem shows only under load.

The limit applies to each Prisma client, and some services create more than one:

| Service                              | Prisma clients                               |
| ------------------------------------ | -------------------------------------------- |
| `ledger`, `user`                     | 3 each                                       |
| `api-gateway`, `oid4vc-verification` | 2 each                                       |
| `notification`                       | 1, or 2 with `ENABLE_NATS_NOTIFICATION=true` |
| `agent-provisioning`                 | 0                                            |
| Every other service (12)             | 1 each                                       |
| **Total, one replica of each**       | **23** (24 with NATS notifications)          |

## Sizing rule

```
sum over services (replicas x Prisma clients x connection_limit) + other connections < max_connections
```

For one replica of each service with a limit of 3: `23 x 3 = 69`.

Other connections to leave room for:

- 3 that Postgres reserves for superusers by default.
- 1 per `api-gateway` replica when `DB_ALERT_ENABLE=true`.
- Migrations: each service container runs `prisma migrate deploy` before it starts.
- Anything else on the same Postgres server, such as agent wallets, Keycloak, backups or monitoring.
- Old and new replicas running side by side during a rolling update.

With two replicas of every service the pools alone need `2 x 69 = 138`, so raise `max_connections` or put a connection
pooler in front of Postgres.

## Changing the limit

- To give one busy service more connections, override `POOL_DATABASE_URL` for that service only. `2 x CPUs + 1` is a
  good upper bound; more connections than that made services slower in our tests.
- When all connections of a client are busy, further queries wait up to 10 seconds and then fail with Prisma error
  `P2024`. If that appears in the logs, look for slow queries first, then raise the limit.

To see the current use, across every database on the server because `max_connections` covers them all:

```sql
SELECT datname, client_addr, state, count(*) FROM pg_stat_activity
WHERE backend_type = 'client backend' GROUP BY 1, 2, 3 ORDER BY 4 DESC;
```
