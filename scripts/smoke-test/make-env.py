#!/usr/bin/env python3
"""Builds .env.smoke from ../../.env.demo: in-network hostnames, generated secrets, health endpoints.

Usage: make-env.py            -> (re)creates .env.smoke
       make-env.py KEY=VALUE  -> sets/overrides keys in an existing .env.smoke
"""
import base64, os, re, secrets, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.join(HERE, "..", "..", ".env.demo")
OUT = os.path.join(HERE, ".env.smoke")
HEALTH_SERVICES = ["user", "utility", "connection", "issuance", "ledger", "organization", "verification",
                   "cloud-wallet", "geolocation", "notification", "webhook", "ecosystem", "oid4vc-issuance",
                   "oid4vc-verification", "x509", "agent-provisioning", "agent-service"]
BUCKETS = {"FILE_SHARING_BUCKET": "credebl-file-sharing", "ORG_LOGO_BUCKET_NAME": "credebl-org-logo",
           "STOREOBJECT_BUCKET": "credebl-storeobject"}


def read(path):
    return open(path).read().splitlines()


def set_keys(lines, values):
    """Replace the (last uncommented) assignment of each key, or append it."""
    for key, value in values.items():
        pat = re.compile(rf"^{re.escape(key)}=")
        idx = [i for i, l in enumerate(lines) if pat.match(l)]
        line = f"{key}={value}"
        if idx:
            for i in idx[:-1]:
                lines[i] = None
            lines[idx[-1]] = line
        else:
            lines.append(line)
    return [l for l in lines if l is not None]


def main():
    if len(sys.argv) > 1:
        lines = read(OUT)
        overrides = {}
        for arg in sys.argv[1:]:
            key, value = arg.split("=", 1)
            overrides[key] = value
        lines = set_keys(lines, overrides)
        open(OUT, "w").write("\n".join(lines) + "\n")
        return
    db_password = secrets.token_hex(16)
    db = f"postgresql://postgres:{db_password}@postgres:5432/credebl"
    values = {
        "POSTGRES_PASSWORD": db_password, "WALLET_STORAGE_PASSWORD": f"'{db_password}'",
        "DATABASE_URL": f'"{db}"', "POOL_DATABASE_URL": f'"{db}?connection_limit=3"',
        "WALLET_STORAGE_HOST": "postgres", "NATS_URL": "nats://nats:4222", "NATS_AUTH_TYPE": "none",
        "NOTIFICATION_NATS_AUTH_TYPE": "none", "REDIS_HOST": "redis", "REDIS_PORT": "6379",
        "API_ENDPOINT": "api-gateway:5000", "UPLOAD_LOGO_HOST": "api-gateway:5000",
        "SOCKET_HOST": "ws://api-gateway:5000", "PLATFORM_URL": "http://api-gateway:5000",
        "CRYPTO_PRIVATE_KEY": "smoke-test-crypto-private-key",
        "KEYCLOAK_DOMAIN": "http://keycloak:8080/", "KEYCLOAK_ADMIN_URL": "http://keycloak:8080",
        "KEYCLOAK_REALM": "credebl-platform", "KEYCLOAK_MANAGEMENT_CLIENT_ID": "credeblClient",
        "KEYCLOAK_MANAGEMENT_CLIENT_SECRET": secrets.token_hex(16),
        "ADMIN_KEYCLOAK_ID": "adminClient", "ADMIN_KEYCLOAK_SECRET": secrets.token_hex(16),
        "FILE_STORAGE_TYPE": "rustfs", "RUSTFS_ENDPOINT": "http://rustfs:9000",
        "RUSTFS_ACCESS_KEY_ID": "rustfsadmin", "RUSTFS_SECRET_ACCESS_KEY": "rustfsadmin",
        "RUSTFS_REGION": "us-east-1", "AWS_REGION": "us-east-1", "AWS_PUBLIC_REGION": "us-east-1",
        "AWS_S3_STOREOBJECT_REGION": "us-east-1", **BUCKETS,
        "SHORTENED_URL_DOMAIN": "http://rustfs:9000/credebl-storeobject",
        "SCHEMA_FILE_SERVER_URL": "http://schema-file-server:4000/",
        "SCHEMA_FILE_SERVER_TOKEN": secrets.token_hex(16),
        "JWT_TOKEN_SECRET": base64.b64encode(secrets.token_bytes(32)).decode(),
        "ENABLE_BAO": "true", "SECRETS_PROVIDER": "openbao", "BAO_URL": "http://openbao:8200",
        "BAO_SECRET_PATH": "secret/data/credebl_resend_api_key", "BAO_ROLE_ID": "", "BAO_SECRET_ID": "",
        "ENABLE_NATS_NOTIFICATION": "false", "PRISMA_LOGS": "error", "LOG_LEVEL": "info",
        "HEALTH_PORT": "8081",
        "HEALTH_TARGETS": ",".join(f"{s}=http://{s}:8081" for s in HEALTH_SERVICES),
        "GEO_LOCATION_MASTER_DATA_IMPORT_SCRIPT": "/prisma/scripts/geo_location_data_import.sh",
    }
    lines = set_keys(read(DEMO), values)
    # Create with 0600 from the start: this file holds generated credentials and
    # must never be briefly world-readable (or follow a pre-existing symlink).
    if os.path.lexists(OUT):
        os.unlink(OUT)
    fd = os.open(OUT, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as env_file:
        env_file.write("\n".join(lines) + "\n")
    print(f"wrote {OUT} ({len(lines)} lines)")


main()
