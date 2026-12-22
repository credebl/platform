import { otelSDK } from './tracer';
import * as dotenv from 'dotenv';
import * as express from 'express';

import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Logger, VERSION_NEUTRAL, VersioningType } from '@nestjs/common';
import * as cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { HttpAdapterHost, NestFactory, Reflector } from '@nestjs/core';
import { AllExceptionsFilter } from '@credebl/common/exception-handler';
import { type MicroserviceOptions, Transport } from '@nestjs/microservices';
import { getNatsOptions } from '@credebl/common/nats.config';
import {
  keycloakCheck,
  logDependencyStatus,
  natsCheck,
  openbaoCheckIfEnabled,
  prismaCheck,
  storageCheck
} from '@credebl/common/health/health-server';
import { PrismaService } from '@credebl/prisma-service';

import helmet from 'helmet';
import { CommonConstants } from '@credebl/common/common.constant';
import NestjsLoggerServiceAdapter from '@credebl/logger/nestjsLoggerServiceAdapter';
import { UpdatableValidationPipe } from '@credebl/common/custom-overrideable-validation-pipe';
import * as useragent from 'express-useragent';
import { EcosystemSwaggerFilter } from './authz/guards/ecosystem-swagger.filter';
import { loadConfigSecrets } from '@credebl/config/secret-storage/secrets-loader';
import { configureTrustProxy } from './trust-proxy.config';

dotenv.config();

async function bootstrap(): Promise<void> {
  await loadConfigSecrets();

  try {
    if (otelSDK) {
      await otelSDK.start();
      // eslint-disable-next-line no-console
      console.log('OpenTelemetry SDK started successfully');
    } else {
      // eslint-disable-next-line no-console
      console.log('OpenTelemetry SDK disabled for this environment');
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to start OpenTelemetry SDK:', error);
  }
  const app = await NestFactory.create(AppModule);

  app.useLogger(app.get(NestjsLoggerServiceAdapter));

  const natsOptions = getNatsOptions(
    CommonConstants.API_GATEWAY_SERVICE,
    process.env.API_GATEWAY_NKEY_SEED,
    process.env.NATS_CREDS_FILE
  );
  app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.NATS,
    options: natsOptions
  });

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.set('x-powered-by', false);
  configureTrustProxy(expressApp);
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));
  app.use(cookieParser());
  app.use(useragent.express());

  app.use((req, res, next) => {
    let err = null;
    try {
      decodeURIComponent(req.path);
    } catch (e) {
      err = e;
    }
    if (err) {
      return res.status(500).json({ message: 'Invalid URL' });
    }
    next();
  });

  const options = new DocumentBuilder()
    .setTitle(`${process.env.PLATFORM_NAME}`)
    .setDescription(`${process.env.PLATFORM_NAME} Platform APIs`)
    .setVersion(process.env.API_GATEWAY_VERSION || '1.0')
    .addBearerAuth()
    .addServer('/')
    .addServer(`${process.env.PUBLIC_DEV_API_URL}`)
    .addServer(`${process.env.PUBLIC_LOCALHOST_URL}`)
    .addServer(`${process.env.PUBLIC_QA_API_URL}`)
    .addServer(`${process.env.PUBLIC_PRODUCTION_API_URL}`)
    .addServer(`${process.env.PUBLIC_SANDBOX_API_URL}`)
    .addServer(`${process.env.API_GATEWAY_PROTOCOL}://${process.env.API_ENDPOINT}`)
    .addServer(`${process.env.API_GATEWAY_PROTOCOL}://${process.env.API_GATEWAY_HOST}`)
    .build();

  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: ['1']
  });

  // Create Swagger document
  let document = SwaggerModule.createDocument(app, options);
  try {
    const ecosystemFilter = app.get(EcosystemSwaggerFilter);
    document = await ecosystemFilter.filterDocument(document);
  } catch (err) {
    Logger.warn('Skipping EcosystemSwaggerFilter due to error', err as Error);
  }

  // Filter operations by tag into a standalone Swagger document
  function filterByTags(doc: OpenAPIObject, tagNames: string[]): OpenAPIObject {
    const filteredPaths: OpenAPIObject['paths'] = {};

    for (const [path, methods] of Object.entries(doc.paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        if (operation.tags && operation.tags.some((tag: string) => tagNames.includes(tag))) {
          if (!filteredPaths[path]) {
            filteredPaths[path] = {};
          }
          filteredPaths[path][method] = operation;
        }
      }
    }

    return {
      ...doc,
      paths: filteredPaths
    };
  }

  // Credential APIs are grouped under DIDComm rather than as a standalone section
  const didcommDoc = filterByTags(document, [
    'connections',
    'verifications',
    'credentials',
    'credential-definitions',
    'revocation-registry',
    'schemas'
  ]);

  const oid4vcDoc = filterByTags(document, ['OID4VC', 'OID4VP']);

  const authDoc = filterByTags(document, ['auth']);

  // Platform and Webhook APIs are excluded from the Utils section
  const utilsDoc = filterByTags(document, ['utilities', 'ledgers', 'geolocation', 'notification']);

  // Default full Swagger
  SwaggerModule.setup('api', app, document);

  // Grouped Swagger UIs
  SwaggerModule.setup('api/didcomm', app, didcommDoc);
  SwaggerModule.setup('api/oid4vc', app, oid4vcDoc);
  SwaggerModule.setup('api/auth', app, authDoc);
  SwaggerModule.setup('api/utils', app, utilsDoc);
  const httpAdapter: HttpAdapterHost = app.get(HttpAdapterHost) as HttpAdapterHost;
  app.useGlobalFilters(new AllExceptionsFilter(httpAdapter));
  const { ENABLE_CORS_IP_LIST } = process.env || {};
  if (ENABLE_CORS_IP_LIST && '' !== ENABLE_CORS_IP_LIST) {
    app.enableCors({
      origin: ENABLE_CORS_IP_LIST.split(','),
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      credentials: true
    });
  }

  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: ['1', VERSION_NEUTRAL]
  });

  app.use(express.static('uploadedFiles/holder-profile'));
  app.use(express.static('uploadedFiles/org-logo'));
  app.use(express.static('uploadedFiles/tenant-logo'));
  app.use(express.static('uploadedFiles/exports'));
  app.use(express.static('resources'));
  app.use(express.static('genesis-file'));
  app.use(express.static('invoice-pdf'));
  app.use(express.static('uploadedFiles/bulk-verification-templates'));
  app.use(express.static('uploadedFiles/import'));
  app.use('/uploadedFiles/dev-org-logo', express.static('uploadedFiles/dev-org-logo'));
  app.use('/uploadedFiles/demo-shortening-url', express.static('uploadedFiles/demo-shortening-url'));

  // Use custom updatable global pipes
  const reflector = app.get(Reflector);
  // Do not echo the rejected value back: a validation error on a key import request would otherwise return the
  // private key in the response body.
  app.useGlobalPipes(
    new UpdatableValidationPipe(reflector, {
      whitelist: true,
      transform: true,
      validationError: { target: false, value: false }
    })
  );
  app.use(
    helmet({
      xssFilter: true
    })
  );
  Logger.log('API-Gateway is listening to NATS', 'NATS-CONNECTION');
  await app.listen(process.env.API_GATEWAY_PORT, `${process.env.API_GATEWAY_HOST}`);
  Logger.log(`API Gateway is listening on port ${process.env.API_GATEWAY_PORT}`, 'Success');

  // Probe and log every dependency the gateway talks to (one line each), like the microservices do
  const dependencyChecks = {
    nats: natsCheck(natsOptions),
    database: prismaCheck(app.get(PrismaService, { strict: false })),
    keycloak: keycloakCheck()
  };
  const storageProbe = storageCheck();
  const openbaoProbe = openbaoCheckIfEnabled();
  void logDependencyStatus('api-gateway', {
    ...dependencyChecks,
    ...(storageProbe ? { rustfs: storageProbe } : {}),
    ...(openbaoProbe ? { openbao: openbaoProbe } : {})
  });

  if ('true' === process.env.DB_ALERT_ENABLE?.trim()?.toLowerCase()) {
    // in case it is enabled, log that
    Logger.log(
      "We have enabled DB alert for 'ledger_null' instances. This would send email in case the 'ledger_id' column in 'org_agents' table is set to null",
      'DB alert enabled'
    );
  }

  if ('true' === (process.env.HIDE_EXPERIMENTAL_OIDC_CONTROLLERS || 'true').trim().toLowerCase()) {
    Logger.warn('Hiding experimental OIDC Controllers: OID4VC, OID4VP, x509 in OpenAPI docs');
    Logger.verbose(
      "To enable the use of experimental OIDC controllers. Set, 'HIDE_EXPERIMENTAL_OIDC_CONTROLLERS' env variable to false"
    );
  }
}
void bootstrap();
