import { Module } from '@nestjs/common';
import { Oid4vcIssuanceService } from './oid4vc-issuance.service';
import { Oid4vcIssuanceController } from './oid4vc-issuance.controller';
import { NATSClient } from '@credebl/common/NATSClient';
import { getNatsOptions } from '@credebl/common/nats.config';
import { CommonConstants } from '@credebl/common/common.constant';
import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { HttpModule } from '@nestjs/axios';

@Module({
  imports: [
    HttpModule,
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.OIDC4VC_ISSUANCE_SERVICE,
            process.env.API_GATEWAY_NKEY_SEED,
            process.env.NATS_CREDS_FILE
          )
        })
      }
    ])
  ],
  controllers: [Oid4vcIssuanceController],
  providers: [Oid4vcIssuanceService, NATSClient]
})
export class Oid4vcIssuanceModule {}
