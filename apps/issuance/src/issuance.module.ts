import { HealthPingModule } from '@credebl/common/health/health-ping';
import { CommonModule } from '@credebl/common';
import { PrismaService } from '@credebl/prisma-service';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { IssuanceController } from './issuance.controller';
import { IssuanceRepository } from './issuance.repository';
import { IssuanceService } from './issuance.service';
import { getNatsOptions } from '@credebl/common/nats.config';
import { OutOfBandIssuance } from '../templates/out-of-band-issuance.template';
import { BullModule } from '@nestjs/bull';
import { CacheModule } from '@nestjs/cache-manager';
import { BulkIssuanceProcessor } from './issuance.processor';
import { StorageService } from '@credebl/storage';
import { UserActivityRepository } from 'libs/user-activity/repositories';
import { CommonConstants, MICRO_SERVICE_NAME } from '@credebl/common/common.constant';
import { LoggerModule } from '@credebl/logger/logger.module';
import { ConfigModule as PlatformConfig } from '@credebl/config/config.module';
import { ContextInterceptorModule } from '@credebl/context/contextInterceptorModule';
import { GlobalConfigModule } from '@credebl/config/global-config.module';
import { NATSClient } from '@credebl/common/NATSClient';
import { StatusListAllocatorService } from '@credebl/status-list';

@Module({
  imports: [
    HealthPingModule.register(CommonConstants.ISSUANCE_SERVICE),
    ConfigModule.forRoot(),
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.ISSUANCE_SERVICE,
            process.env.ISSUANCE_NKEY_SEED,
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
    CacheModule.register(),
    BullModule.forRoot({
      redis: {
        host: process.env.REDIS_HOST,
        port: parseInt(process.env.REDIS_PORT)
      }
    }),
    BullModule.registerQueue({
      name: 'bulk-issuance'
    })
  ],
  controllers: [IssuanceController],
  providers: [
    IssuanceService,
    IssuanceRepository,
    UserActivityRepository,
    StatusListAllocatorService,
    PrismaService,
    Logger,
    OutOfBandIssuance,
    BulkIssuanceProcessor,
    StorageService,
    NATSClient,
    {
      provide: MICRO_SERVICE_NAME,
      useValue: 'IssuanceService'
    }
  ],
  exports: [CacheModule]
})
export class IssuanceModule {}
