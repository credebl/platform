import { HealthPingModule } from '@credebl/common/health/health-ping';
import { Logger, Module } from '@nestjs/common';
import { CloudWalletController } from './cloud-wallet.controller';
import { CloudWalletService } from './cloud-wallet.service';
import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { CommonModule } from '@credebl/common';
import { CacheModule } from '@nestjs/cache-manager';
import { getNatsOptions } from '@credebl/common/nats.config';
import { PrismaService } from '@credebl/prisma-service';
import { CloudWalletRepository } from './cloud-wallet.repository';
import { GlobalConfigModule } from '@credebl/config/global-config.module';
import { LoggerModule } from '@credebl/logger/logger.module';
import { ConfigModule as PlatformConfig } from '@credebl/config/config.module';
import { ContextInterceptorModule } from '@credebl/context/contextInterceptorModule';
import { CommonConstants, MICRO_SERVICE_NAME } from '@credebl/common/common.constant';

@Module({
  imports: [
    HealthPingModule.register(CommonConstants.CLOUD_WALLET_SERVICE),
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.CLOUD_WALLET_SERVICE,
            process.env.CLOUD_WALLET_NKEY_SEED,
            process.env.NATS_CREDS_FILE
          )
        })
      }
    ]),

    CommonModule,
    GlobalConfigModule,
    LoggerModule,
    PlatformConfig,
    ContextInterceptorModule,
    CacheModule.register()
  ],
  controllers: [CloudWalletController],
  providers: [
    CloudWalletService,
    CloudWalletRepository,
    PrismaService,
    Logger,
    {
      provide: MICRO_SERVICE_NAME,
      useValue: 'cloud-wallet'
    }
  ]
})
export class CloudWalletModule {}
