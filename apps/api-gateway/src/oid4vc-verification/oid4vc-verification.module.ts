import { Module } from '@nestjs/common';
import { Oid4vcVerificationService } from './oid4vc-verification.service';
import { Oid4vcVerificationController } from './oid4vc-verification.controller';
import { NATSClient } from '@credebl/common/NATSClient';
import { getNatsOptions } from '@credebl/common/nats.config';
import { CommonConstants } from '@credebl/common/common.constant';
import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { HttpModule } from '@nestjs/axios';
import { LoggerModule } from '@credebl/logger';

@Module({
  imports: [
    HttpModule,
    LoggerModule,
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.OIDC4VC_VERIFICATION_SERVICE,
            process.env.API_GATEWAY_NKEY_SEED,
            process.env.NATS_CREDS_FILE
          )
        })
      }
    ])
  ],
  controllers: [Oid4vcVerificationController],
  providers: [Oid4vcVerificationService, NATSClient]
})
export class Oid4vpModule {}
