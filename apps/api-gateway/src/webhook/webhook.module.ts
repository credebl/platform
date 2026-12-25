import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { Module } from '@nestjs/common';
import { WebhookController } from './webhook.controller';
import { WebhookService } from './webhook.service';
import { CommonService } from '@credebl/common';
import { HttpModule } from '@nestjs/axios';
import { getNatsOptions } from '@credebl/common/nats.config';
import { StorageService } from '@credebl/storage';
import { CommonConstants } from '@credebl/common/common.constant';
import { NATSClient } from '@credebl/common/NATSClient';

@Module({
  imports: [
    HttpModule,
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.WEBHOOK_SERVICE,
            process.env.API_GATEWAY_NKEY_SEED,
            process.env.NATS_CREDS_FILE
          )
        })
      }
    ])
  ],
  controllers: [WebhookController],
  providers: [WebhookService, CommonService, StorageService, NATSClient]
})
export class WebhookModule {}
