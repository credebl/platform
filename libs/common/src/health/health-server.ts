import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { connect as netConnect } from 'node:net';
import { INestMicroservice, Logger } from '@nestjs/common';
import { PrismaService } from '@credebl/prisma-service';
import { connect as natsConnect, ConnectionOptions, NatsConnection } from 'nats';

export type HealthCheck = () => Promise<void>;

export interface IHealthServerOptions {
  serviceName: string;
  /** Port to listen on. Defaults to process.env.HEALTH_PORT; the listener is disabled when neither is set. */
  port?: number | string;
  /** Named readiness checks. Each must resolve when the dependency is reachable and reject otherwise. */
  checks?: Record<string, HealthCheck>;
}

const CHECK_TIMEOUT_MS = 3000;
const logger = new Logger('HealthServer');

const withTimeout = async (name: string, check: HealthCheck): Promise<void> => {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${name} check timed out after ${CHECK_TIMEOUT_MS}ms`)),
      CHECK_TIMEOUT_MS
    );
  });
  try {
    await Promise.race([check(), timeout]);
  } finally {
    clearTimeout(timer);
  }
};

export const runChecks = async (
  checks: Record<string, HealthCheck>
): Promise<{ ready: boolean; checks: Record<string, 'up' | 'down'> }> => {
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, check]): Promise<[string, 'up' | 'down']> => {
      try {
        await withTimeout(name, check);
        return [name, 'up'];
      } catch (error) {
        logger.warn(`Readiness check "${name}" failed: ${(error as Error)?.message}`);
        return [name, 'down'];
      }
    })
  );
  const result = Object.fromEntries(entries);
  return { ready: entries.every(([, status]) => 'up' === status), checks: result };
};

/** Database check: runs `SELECT 1` through any Prisma client. */
export const prismaCheck =
  (prisma: { $queryRaw: (query: TemplateStringsArray) => Promise<unknown> }): HealthCheck =>
  async () => {
    await prisma.$queryRaw`SELECT 1`;
  };

/**
 * NATS check: keeps one dedicated connection (same credentials as the service) and flushes on it,
 * so a reply from the server proves the broker is reachable and the credentials are accepted.
 */
export const natsCheck = (options: ConnectionOptions): HealthCheck => {
  let pending: Promise<NatsConnection> | undefined;
  return async () => {
    // Overlapping calls (startup retries, readiness requests) share one connect attempt instead of leaking sockets.
    if (!pending) {
      pending = natsConnect({ ...options, name: 'health-check' });
      pending.catch(() => {
        pending = undefined;
      });
    }
    const connection = await pending;
    if (connection.isClosed()) {
      pending = undefined;
      throw new Error('NATS health connection is closed; reconnecting on the next check');
    }
    await connection.flush();
  };
};

/** Redis check: TCP reachability of REDIS_HOST:REDIS_PORT. */
export const redisCheck =
  (host = process.env.REDIS_HOST, port = Number(process.env.REDIS_PORT) || 6379): HealthCheck =>
  () =>
    new Promise<void>((resolve, reject) => {
      if (!host) {
        reject(new Error('REDIS_HOST is not set'));
        return;
      }
      const socket = netConnect({ host, port });
      socket.setTimeout(CHECK_TIMEOUT_MS);
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('timeout', () => {
        socket.destroy();
        reject(new Error('Redis connection timed out'));
      });
      socket.once('error', (error) => {
        socket.destroy();
        reject(error);
      });
    });

/** Strips trailing slashes without a regular expression (a `/\/+$/` pattern backtracks on long runs of '/'). */
const trimTrailingSlashes = (value: string): string => {
  let end = value.length;
  while (0 < end && '/' === value[end - 1]) {
    end--;
  }
  return value.slice(0, end);
};

const httpProbe = async (url: string, accept: (status: number) => boolean, label: string): Promise<void> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
  try {
    if (!accept(response.status)) {
      throw new Error(`${label} responded with HTTP ${response.status}`);
    }
  } finally {
    await response.body?.cancel().catch(() => undefined);
  }
};

/** Keycloak check: the configured realm answers on its public endpoint (proves the server is up and the realm exists). */
export const keycloakCheck =
  (domain = process.env.KEYCLOAK_DOMAIN, realm = process.env.KEYCLOAK_REALM): HealthCheck =>
  async () => {
    if (!domain || !realm) {
      throw new Error('KEYCLOAK_DOMAIN or KEYCLOAK_REALM is not set');
    }
    await httpProbe(
      `${trimTrailingSlashes(domain)}/realms/${realm}`,
      (status) => 200 === status,
      `Keycloak realm "${realm}"`
    );
  };

/** OpenBao check: /v1/sys/health reports initialized and unsealed (200 active, 429 standby). */
export const openbaoCheck =
  (baseUrl = process.env.BAO_URL): HealthCheck =>
  async () => {
    if (!baseUrl) {
      throw new Error('BAO_URL is not set');
    }
    await httpProbe(
      `${trimTrailingSlashes(baseUrl)}/v1/sys/health`,
      (status) => 200 === status || 429 === status,
      'OpenBao'
    );
  };

const STORAGE_BUCKET_ENV_VARS = ['FILE_SHARING_BUCKET', 'ORG_LOGO_BUCKET_NAME', 'STOREOBJECT_BUCKET'];

/**
 * RustFS/S3 check: HeadBucket with the service's own credentials. Only defined for FILE_STORAGE_TYPE=rustfs.
 * `requiredBucketEnvVars` names the buckets the service really uses; the check fails when one of them is unset.
 * Without it every configured bucket is probed (unset ones are skipped).
 */
export const storageCheck = (requiredBucketEnvVars?: string[]): HealthCheck | undefined => {
  if ('rustfs' !== process.env.FILE_STORAGE_TYPE) {
    return undefined;
  }
  return async () => {
    const names = requiredBucketEnvVars ?? STORAGE_BUCKET_ENV_VARS;
    const unset = requiredBucketEnvVars ? names.filter((name) => !process.env[name]) : [];
    if (0 < unset.length) {
      throw new Error(`${unset.join(', ')} is not set`);
    }
    const buckets = names.map((name) => process.env[name]).filter((bucket): bucket is string => Boolean(bucket));
    if (0 === buckets.length) {
      throw new Error('No storage bucket names are set');
    }
    const { S3 } = await import('aws-sdk');
    const client = new S3({
      endpoint: process.env.RUSTFS_ENDPOINT || 'http://localhost:9000', // same default as RustFsStorageService
      accessKeyId: process.env.RUSTFS_ACCESS_KEY_ID,
      secretAccessKey: process.env.RUSTFS_SECRET_ACCESS_KEY,
      region: process.env.RUSTFS_REGION || process.env.AWS_REGION || 'us-east-1',
      s3ForcePathStyle: true,
      httpOptions: { timeout: CHECK_TIMEOUT_MS, connectTimeout: CHECK_TIMEOUT_MS }
    });
    await Promise.all(buckets.map((Bucket) => client.headBucket({ Bucket }).promise()));
  };
};

const STARTUP_ATTEMPTS = 3;
const STARTUP_RETRY_DELAY_MS = 2000;

/**
 * Probes every dependency once at startup (with a couple of retries, because infrastructure may still be
 * coming up) and logs one line per dependency plus a summary. Failures are logged as errors but never stop
 * the service. Returns true when every dependency is reachable.
 */
export const logDependencyStatus = async (
  serviceName: string,
  checks: Record<string, HealthCheck>
): Promise<boolean> => {
  const startupLogger = new Logger('Dependencies');
  const probe = async (name: string, check: HealthCheck, attempt = 1): Promise<boolean> => {
    const started = Date.now();
    try {
      await withTimeout(name, check);
      startupLogger.log(`${serviceName}: ${name} connected (${Date.now() - started}ms)`);
      return true;
    } catch (error) {
      if (STARTUP_ATTEMPTS === attempt) {
        startupLogger.error(`${serviceName}: ${name} NOT reachable: ${(error as Error)?.message}`);
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, STARTUP_RETRY_DELAY_MS));
      return probe(name, check, attempt + 1);
    }
  };
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, check]): Promise<[string, boolean]> => [name, await probe(name, check)])
  );
  const summary = entries.map(([name, up]) => `${name}=${up ? 'up' : 'DOWN'}`).join(' ');
  const allUp = entries.every(([, up]) => up);
  if (allUp) {
    startupLogger.log(`${serviceName}: all dependencies reachable (${summary})`);
  } else {
    startupLogger.error(`${serviceName}: some dependencies are NOT reachable (${summary})`);
  }
  return allUp;
};

const send = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

export const createHealthRequestHandler =
  ({ serviceName, checks = {} }: Pick<IHealthServerOptions, 'serviceName' | 'checks'>) =>
  async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = (req.url ?? '').split('?')[0].replace(/\/+$/, '');
    if ('GET' !== req.method && 'HEAD' !== req.method) {
      send(res, 405, { status: 'error', message: 'Method not allowed' });
      return;
    }
    if ('/health/live' === path) {
      send(res, 200, { status: 'ok', service: serviceName });
      return;
    }
    if ('/health/ready' === path) {
      const { ready, checks: results } = await runChecks(checks);
      send(res, ready ? 200 : 503, { status: ready ? 'ok' : 'unavailable', service: serviceName, checks: results });
      return;
    }
    send(res, 404, { status: 'error', message: 'Not found' });
  };

/**
 * Starts the optional health listener of a NATS microservice.
 * Disabled (returns undefined) unless HEALTH_PORT is set. Failing to bind never stops the service.
 */
export const startHealthServer = (options: IHealthServerOptions): Server | undefined => {
  const rawPort = options.port ?? process.env.HEALTH_PORT;
  if (undefined === rawPort || '' === String(rawPort).trim()) {
    return undefined;
  }
  const port = Number(rawPort);
  if (!Number.isInteger(port) || 0 > port || 65535 < port) {
    logger.warn(`Invalid HEALTH_PORT "${rawPort}" for ${options.serviceName}; health endpoints are disabled`);
    return undefined;
  }

  const handler = createHealthRequestHandler(options);
  const server = createServer((req, res) => {
    handler(req, res).catch((error) => {
      logger.error(`Health request failed: ${(error as Error)?.message}`);
      if (!res.headersSent) {
        send(res, 500, { status: 'error' });
      }
    });
  });
  server.on('error', (error) => logger.error(`Health server for ${options.serviceName} failed: ${error.message}`));
  server.listen(port, () =>
    logger.log(`${options.serviceName} health endpoints on :${port} (/health/live, /health/ready)`)
  );
  return server;
};

/** Builds the OpenBao check only when remote secrets are enabled (same switch as the secrets loader). */
export const openbaoCheckIfEnabled = (): HealthCheck | undefined =>
  'true' === process.env.ENABLE_BAO?.trim()?.toLowerCase() ? openbaoCheck() : undefined;

/**
 * Wires the standard checks for a microservice: NATS always, the database unless `database: false`
 * (services that do not provide PrismaService), Redis when `redis` is set, Keycloak when `keycloak` is set, RustFS when `storage` is set
 * (and FILE_STORAGE_TYPE=rustfs) and OpenBao when ENABLE_BAO=true.
 *
 * Every dependency is probed once at startup and logged ("<service>: <dependency> connected"), whether or not
 * HEALTH_PORT is set. The /health/live and /health/ready listener is only started when HEALTH_PORT is set.
 * Call after `app.listen()`.
 */
export const startMicroserviceHealth = (
  app: INestMicroservice,
  serviceName: string,
  natsOptions: ConnectionOptions,
  {
    database = true,
    redis = false,
    keycloak = false,
    storage = false
  }: { database?: boolean; redis?: boolean; keycloak?: boolean; storage?: boolean | string[] } = {}
): Server | undefined => {
  const checks: Record<string, HealthCheck> = { nats: natsCheck(natsOptions) };
  if (database) {
    // Services without PrismaService must pass `database: false`: Nest's proxy exits the process on a failed lookup.
    checks.database = prismaCheck(app.get(PrismaService, { strict: false }));
  }
  if (redis) {
    checks.redis = redisCheck();
  }
  if (keycloak) {
    checks.keycloak = keycloakCheck();
  }
  let storageProbe: HealthCheck | undefined;
  if (storage) {
    storageProbe = storageCheck(Array.isArray(storage) ? storage : undefined);
  }
  if (storageProbe) {
    checks.rustfs = storageProbe;
  }
  const openbaoProbe = openbaoCheckIfEnabled();
  if (openbaoProbe) {
    checks.openbao = openbaoProbe;
  }

  void logDependencyStatus(serviceName, checks);

  if (!process.env.HEALTH_PORT) {
    return undefined;
  }
  return startHealthServer({ serviceName, checks });
};
