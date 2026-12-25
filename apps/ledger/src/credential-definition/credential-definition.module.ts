import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { Logger, Module } from '@nestjs/common';

import { CommonModule } from '@credebl/common';
import { CredentialDefinitionController } from './credential-definition.controller';
import { CredentialDefinitionRepository } from './repositories/credential-definition.repository';
import { CredentialDefinitionService } from './credential-definition.service';
import { HttpModule } from '@nestjs/axios';
import { PrismaService } from '@credebl/prisma-service';
import { CacheModule } from '@nestjs/cache-manager';
import { getNatsOptions } from '@credebl/common/nats.config';
import { CommonConstants } from '@credebl/common/common.constant';
import { NATSClient } from '@credebl/common/NATSClient';
@Module({
  imports: [
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.CREDENTIAL_DEFINITION_SERVICE,
            process.env.CREDENTAILDEFINITION_NKEY_SEED,
            process.env.NATS_CREDS_FILE
          )
        })
      }
    ]),
    HttpModule,
    CommonModule,
    CacheModule.register()
  ],
  providers: [CredentialDefinitionService, CredentialDefinitionRepository, Logger, PrismaService, NATSClient],
  controllers: [CredentialDefinitionController]
})
export class CredentialDefinitionModule {}
