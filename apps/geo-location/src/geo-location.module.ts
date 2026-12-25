import { HealthPingModule } from '@credebl/common/health/health-ping';
import { Logger, Module } from '@nestjs/common';
import { GeoLocationController } from './geo-location.controller';
import { GeoLocationService } from './geo-location.service';
import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { CommonModule } from '@credebl/common';
import { CacheModule } from '@nestjs/cache-manager';
import { getNatsOptions } from '@credebl/common/nats.config';
import { PrismaService } from '@credebl/prisma-service';
import { GeoLocationRepository } from './geo-location.repository';
import { CommonConstants } from '@credebl/common/common.constant';
import { GlobalConfigModule } from '@credebl/config/global-config.module';
import { ConfigModule as PlatformConfig } from '@credebl/config/config.module';
import { LoggerModule } from '@credebl/logger/logger.module';
import { ContextInterceptorModule } from '@credebl/context/contextInterceptorModule';

@Module({
  imports: [
    HealthPingModule.register(CommonConstants.GEO_LOCATION_SERVICE),
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(
            CommonConstants.GEO_LOCATION_SERVICE,
            process.env.GEOLOCATION_NKEY_SEED,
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
  controllers: [GeoLocationController],
  providers: [GeoLocationService, Logger, PrismaService, GeoLocationRepository]
})
export class GeoLocationModule {}
