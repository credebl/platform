import { CommonConstants } from '@credebl/common/common.constant';
import { getNatsOptions } from '@credebl/common/nats.config';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClientsModule, NatsOptions, Transport } from '@nestjs/microservices';
import { RevocationService } from './revocation.service';
import { RevocationController } from './revocation.controller';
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
            CommonConstants.ISSUANCE_SERVICE,
            process.env.API_GATEWAY_NKEY_SEED,
            process.env.NATS_CREDS_FILE
          )
        })
      }
    ])
  ],
  controllers: [RevocationController],
  providers: [RevocationService, NATSClient]
})
export class RevocationModule {}
