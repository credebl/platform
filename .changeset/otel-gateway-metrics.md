---
'api-gateway': minor
---

Add optional OpenTelemetry metrics export to the API gateway. When `OTEL_METRICS_OTLP_ENDPOINT` is set (together with `IS_ENABLE_OTEL=true`), the gateway exports HTTP request counts and durations, including error responses, over OTLP; the export interval is `OTEL_METRICS_EXPORT_INTERVAL_MS` (default 15000). Without the new variable nothing changes: traces and logs are exported as before.
