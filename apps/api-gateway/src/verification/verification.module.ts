import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';

import { ConfigModule } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';
import { getNatsOptions } from '@credebl/common/nats.config';
import { CommonConstants } from '@credebl/common/common.constant';
import { NATSClient } from '@credebl/common/NATSClient';

@Module({
  imports: [
    ConfigModule.forRoot(),
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.VERIFICATION_SERVICE,
            process.env.API_GATEWAY_NKEY_SEED,
            process.env.NATS_CREDS_FILE
          )
        })
      }
    ])
  ],
  controllers: [VerificationController],
  providers: [VerificationService, NATSClient]
})
export class VerificationModule {}
