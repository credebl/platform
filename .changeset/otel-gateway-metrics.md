---
'api-gateway': minor
---

Add `OTEL_METRICS_OTLP_ENDPOINT` to choose where the API gateway sends OpenTelemetry metrics. With `IS_ENABLE_OTEL=true`, the gateway exports HTTP request counts and durations, including error responses, over OTLP to that endpoint; the export interval is `OTEL_METRICS_EXPORT_INTERVAL_MS` (default 15000). Without the new variable nothing changes: the SDK keeps its default metrics exporter and traces and logs are exported as before.
