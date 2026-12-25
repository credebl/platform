---
'api-gateway': patch
---

Bulk issuance now waits for each row to finish. Before, the queue marked a row as done as soon as it started, so nothing limited how many rows ran at once, rows in progress were lost when the issuance service stopped, and a file could be closed while rows were still being issued. Interrupted rows are now run again after a restart, and rows already recorded as issued are not sent twice. The new `BULK_ISSUANCE_CONCURRENCY` environment variable (default 50) sets how many rows one issuance service instance processes at the same time.
