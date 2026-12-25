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
  private readonly allowedAudiences: string[];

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
      // `aud` is checked in validate(): organisation client tokens carry none
      algorithms: ['RS256']
    });

    this.allowedAudiences = audience;
  }

  /**
   * A Keycloak client_credentials token for an organisation client (client id = organisation UUID).
   * These clients have `fullScopeAllowed: false` and no roles on their service account, so Keycloak
   * issues no `aud`, and the grant creates no session, so no `sid` either.
   */
  private static isOrganisationClientToken(payload: JwtPayload): boolean {
    const clientId = payload?.client_id;

    return (
      'string' === typeof clientId &&
      uuidRegex.test(clientId) &&
      clientId === payload.azp &&
      `service-account-${clientId.toLowerCase()}` === payload.preferred_username &&
      'password' !== payload.gty &&
      !payload.sid
    );
  }

  private isAudienceAllowed(payload: JwtPayload): boolean {
    if (undefined === payload?.aud) {
      return JwtStrategy.isOrganisationClientToken(payload);
    }

    return [payload.aud].flat().some((audience) => this.allowedAudiences.includes(audience));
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

    if (!this.isAudienceAllowed(payload)) {
      throw new UnauthorizedException(ResponseMessages.user.error.invalidAccessToken);
    }

    const isServiceToken = JwtStrategy.isServiceToken(payload);
    const sessionId = payload?.sid;
    if (!sessionId && !isServiceToken && !JwtStrategy.isOrganisationClientToken(payload)) {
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
