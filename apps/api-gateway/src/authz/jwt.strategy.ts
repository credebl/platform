/* eslint-disable camelcase */
import * as dotenv from 'dotenv';

import { uuidRegex } from '@credebl/common/common.constant';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';

import { AuthzService } from './authz.service';
import { IOrganization } from '@credebl/common/interfaces/organization.interface';
import { JwtPayload } from './jwt-payload.interface';
import { OrganizationService } from '../organization/organization.service';
import { PassportStrategy } from '@nestjs/passport';
import { ResponseMessages } from '@credebl/common/response-messages';
import { UserService } from '../user/user.service';
import { createJwtSecretProvider, getJwtVerificationConfig } from './keycloak-jwt.config';

dotenv.config();

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly logger = new Logger('Jwt Strategy');

  constructor(
    private readonly usersService: UserService,
    private readonly organizationService: OrganizationService,
    private readonly authzService: AuthzService
  ) {
    const { issuers, audience } = getJwtVerificationConfig();

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKeyProvider: createJwtSecretProvider(issuers),
      issuer: [...issuers, ...issuers.map((issuer) => `${issuer}/`)],
      audience,
      algorithms: ['RS256']
    });
  }

  private static isServiceToken(payload: JwtPayload): boolean {
    if ('client_credentials' === payload?.gty || 'password' === payload?.gty) {
      return 'client_credentials' === payload?.gty;
    }

    return payload?.hasOwnProperty('client_id') && !uuidRegex.test(String(payload['client_id']));
  }

  async validate(payload: JwtPayload): Promise<object> {
    let userDetails = null;
    let userInfo;

    const isServiceToken = JwtStrategy.isServiceToken(payload);
    const sessionId = payload?.sid;
    if (!sessionId && !isServiceToken) {
      throw new UnauthorizedException(ResponseMessages.user.error.invalidAccessToken);
    }

    if (sessionId) {
      let sessionDetails = null;
      try {
        sessionDetails = await this.authzService.checkSession(sessionId);
      } catch (error) {
        this.logger.log('Error in JWT Stratergy while fetching session details', JSON.stringify(error, null, 2));
      }
      if (!sessionDetails) {
        throw new UnauthorizedException(ResponseMessages.user.error.invalidAccessToken);
      }
    }
    if (payload?.email) {
      userInfo = await this.usersService.getUserByUserIdInKeycloak(payload?.email);
    }

    if (payload.hasOwnProperty('client_id') && uuidRegex.test(payload['client_id'])) {
      const orgDetails: IOrganization = await this.organizationService.findOrganizationOwner(payload['client_id']);
      this.logger.log('Organization details fetched');
      if (!orgDetails) {
        throw new NotFoundException(ResponseMessages.organisation.error.orgNotFound);
      }

      // eslint-disable-next-line prefer-destructuring
      const userOrgDetails = 0 < orgDetails.userOrgRoles.length && orgDetails.userOrgRoles[0];
      userDetails = userOrgDetails.user;
      userDetails.userOrgRoles = [];
      userDetails.userOrgRoles.push({
        id: userOrgDetails.id,
        userId: userOrgDetails.userId,
        orgRoleId: userOrgDetails.orgRoleId,
        orgId: userOrgDetails.orgId,
        orgRole: userOrgDetails.orgRole
      });

      this.logger.log('User details set');
    } else if (!payload.hasOwnProperty('client_id')) {
      userDetails = await this.usersService.findUserinKeycloak(payload.sub);
    }

    if (!userDetails && !isServiceToken) {
      throw new NotFoundException(ResponseMessages.user.error.notFound);
    }
    //TODO patch to QA
    if (userInfo && userInfo?.['attributes'] && userInfo?.['attributes']?.userRole) {
      userDetails['userRole'] = userInfo?.['attributes']?.userRole;
    }

    if (userDetails && payload?.ecosystem_access) {
      userDetails.ecosystem_access = payload.ecosystem_access;
    }

    return {
      ...userDetails,
      ...payload
    };
  }
}
