import { HealthPingModule } from '@credebl/common/health/health-ping';
import { CommonModule } from '@credebl/common';
import { getNatsOptions } from '@credebl/common/nats.config';
import { shouldLoadNatsNotification } from '@credebl/common/common.utils';
import { CacheModule } from '@nestjs/cache-manager';
import { ConditionalModule, ConfigModule } from '@nestjs/config';
import { Logger, Module } from '@nestjs/common';
import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';
import { PrismaService } from '@credebl/prisma-service';
import { NotificationRepository } from './notification.repository';
import { CommonConstants } from '@credebl/common/common.constant';
import { GlobalConfigModule } from '@credebl/config/global-config.module';
import { ConfigModule as PlatformConfig } from '@credebl/config/config.module';
import { LoggerModule } from '@credebl/logger/logger.module';
import { ContextInterceptorModule } from '@credebl/context/contextInterceptorModule';
import { HolderNotificationRepository } from './holder-notification.repository';
import { NatsModule } from './nats/nats.module';

@Module({
  imports: [
    HealthPingModule.register(CommonConstants.NOTIFICATION_SERVICE),
    ConfigModule.forRoot(),
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.NOTIFICATION_SERVICE,
            process.env.NOTIFICATION_NKEY_SEED,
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
    CacheModule.register({ host: process.env.REDIS_HOST, port: process.env.REDIS_PORT }),
    ConditionalModule.registerWhen(NatsModule, shouldLoadNatsNotification)
  ],
  controllers: [NotificationController],
  providers: [NotificationService, NotificationRepository, HolderNotificationRepository, PrismaService, Logger]
})
export class NotificationModule {}
