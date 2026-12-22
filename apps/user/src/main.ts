import '@credebl/config/secret-storage/trim-env.init';
import * as dotenv from 'dotenv';

import { MicroserviceOptions, Transport } from '@nestjs/microservices';

import { CommonConstants } from '@credebl/common/common.constant';
import { HttpExceptionFilter } from 'libs/http-exception.filter';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import NestjsLoggerServiceAdapter from '@credebl/logger/nestjsLoggerServiceAdapter';
import { UserModule } from './user.module';
import { getNatsOptions } from '@credebl/common/nats.config';
import { startMicroserviceHealth } from '@credebl/common/health/health-server';
import { loadConfigSecrets } from '@credebl/config/secret-storage/secrets-loader';

dotenv.config();

const logger = new Logger();

async function bootstrap(): Promise<void> {
  await loadConfigSecrets();
  const natsOptions = getNatsOptions(
    CommonConstants.USER_SERVICE,
    process.env.USER_NKEY_SEED,
    process.env.NATS_CREDS_FILE
  );
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(UserModule, {
    transport: Transport.NATS,
    options: natsOptions
  });
  app.useLogger(app.get(NestjsLoggerServiceAdapter));
  app.useGlobalFilters(new HttpExceptionFilter());

  await app.listen();
  startMicroserviceHealth(app, CommonConstants.USER_SERVICE, natsOptions, { keycloak: true });
  logger.log('User Microservice is listening to NATS ');
  const supportedProviders = ['sendgrid', 'resend', 'smtp'] as const;
  type EmailProvider = (typeof supportedProviders)[number];
  const provider = process.env.EMAIL_PROVIDER?.toLowerCase();

  if (!provider) {
    Logger.warn(
      `Email service is disabled because EMAIL_PROVIDER is not set. ` +
        `Configure EMAIL_PROVIDER (sendgrid, resend, or smtp) to enable sending emails.`
    );
  } else if (!supportedProviders.includes(provider as EmailProvider)) {
    Logger.warn(
      `Unknown EMAIL_PROVIDER value "${process.env.EMAIL_PROVIDER}". ` +
        `Supported providers are: sendgrid, resend, smtp. ` +
        `Email service will be disabled.`
    );
  } else {
    const Emailprovider = provider as EmailProvider;
    logger.log(`Email provider configured: ${Emailprovider}`);
  }
}
void bootstrap();
