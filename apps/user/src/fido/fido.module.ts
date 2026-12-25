import { CommonConstants } from '@credebl/common/common.constant';
import { getNatsOptions } from '@credebl/common/nats.config';
import { ClientsModule, Transport, NatsOptions } from '@nestjs/microservices';
import { Logger, Module } from '@nestjs/common';

import { ClientRegistrationService } from '@credebl/client-registration';
import { CommonModule } from '@credebl/common';
import { FidoController } from './fido.controller';
import { FidoService } from './fido.service';
import { FidoUserRepository } from '../../repositories/fido-user.repository';
import { HttpModule } from '@nestjs/axios';
import { KeycloakUrlService } from '@credebl/keycloak-url';
import { OrgRolesRepository } from 'libs/org-roles/repositories';
import { OrgRolesService } from '@credebl/org-roles';
import { PrismaService } from '@credebl/prisma-service';
import { SupabaseService } from '@credebl/supabase';
import { UserActivityRepository } from 'libs/user-activity/repositories';
import { UserActivityService } from '@credebl/user-activity';
import { UserDevicesRepository } from '../../repositories/user-device.repository';
import { UserOrgRolesRepository } from 'libs/user-org-roles/repositories';
import { UserOrgRolesService } from '@credebl/user-org-roles';
import { UserRepository } from '../../repositories/user.repository';
import { UserService } from '../user.service';
import { StorageService } from '@credebl/storage';
import { NATSClient } from '@credebl/common/NATSClient';

@Module({
  imports: [
    ClientsModule.registerAsync([
      {
        name: 'NATS_CLIENT',
        useFactory: (): NatsOptions => ({
          transport: Transport.NATS,
          options: getNatsOptions(CommonConstants.FIDO_SERVICE, process.env.USER_NKEY_SEED, process.env.NATS_CREDS_FILE)
        })
      }
    ]),
    HttpModule,
    CommonModule
  ],
  controllers: [FidoController],
  providers: [
    StorageService,
    UserService,
    PrismaService,
    FidoService,
    UserRepository,
    UserDevicesRepository,
    ClientRegistrationService,
    SupabaseService,
    Logger,
    KeycloakUrlService,
    FidoUserRepository,
    OrgRolesService,
    UserOrgRolesService,
    OrgRolesRepository,
    UserOrgRolesRepository,
    UserActivityService,
    UserActivityRepository,
    NATSClient
  ]
})
export class FidoModule {}
