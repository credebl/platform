import '@credebl/config/secret-storage/trim-env.init';
import * as dotenv from 'dotenv';

import { IAgentSpinupDto, IUserRequestInterface } from './interface/agent-service.interface';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';

import { AgentServiceModule } from './agent-service.module';
import { AgentServiceService } from './agent-service.service';
import { CommonConstants } from '@credebl/common/common.constant';
import { HttpExceptionFilter } from 'libs/http-exception.filter';
import { Ledgers } from '@credebl/enum/enum';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import NestjsLoggerServiceAdapter from '@credebl/logger/nestjsLoggerServiceAdapter';
import { getNatsOptions } from '@credebl/common/nats.config';
import { startMicroserviceHealth } from '@credebl/common/health/health-server';
import { loadConfigSecrets } from '@credebl/config/secret-storage/secrets-loader';

dotenv.config();

const logger = new Logger();

async function bootstrap(): Promise<void> {
  await loadConfigSecrets();
  const natsOptions = getNatsOptions(
    CommonConstants.AGENT_SERVICE,
    process.env.AGENT_SERVICE_NKEY_SEED,
    process.env.NATS_CREDS_FILE
  );
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AgentServiceModule, {
    transport: Transport.NATS,
    options: natsOptions
  });
  app.useLogger(app.get(NestjsLoggerServiceAdapter));
  app.useGlobalFilters(new HttpExceptionFilter());

  await app.listen();
  startMicroserviceHealth(app, CommonConstants.AGENT_SERVICE, natsOptions);
  logger.log('Agent-Service Microservice is listening to NATS ');

  let user: IUserRequestInterface;

  const agentSpinupPayload: IAgentSpinupDto = {
    walletName: process.env.PLATFORM_WALLET_NAME,
    walletPassword: process.env.PLATFORM_WALLET_PASSWORD,
    seed: process.env.PLATFORM_SEED,
    orgName: `${CommonConstants.PLATFORM_ADMIN_ORG}`,
    platformAdminEmail: process.env.PLATFORM_ADMIN_EMAIL,
    tenant: true,
    ledgerName: [Ledgers.Bcovrin_Testnet, Ledgers.Indicio_Demonet, Ledgers.Indicio_Mainnet, Ledgers.Indicio_Testnet],
    keyType: `${CommonConstants.KEYTYPE}`,
    method: `${CommonConstants.METHOD}`,
    network: `${CommonConstants.NETWORK}`,
    role: `${CommonConstants.ROLE}`
  };

  const agentService = app.get(AgentServiceService);
  await agentService.walletProvision(agentSpinupPayload, user);
}

process.on('unhandledRejection', (reason) => {
  logger.error(reason);
  process.exitCode = 1;
});

void bootstrap();
