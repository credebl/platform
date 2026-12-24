import * as dotenv from 'dotenv';

import { ExtractJwt, Strategy } from 'passport-jwt';
import { Injectable, UnauthorizedException } from '@nestjs/common';

import { JwtPayload } from './jwt-payload.interface';
import { PassportStrategy } from '@nestjs/passport';
import { createJwtSecretProvider, getJwtVerificationConfig } from './keycloak-jwt.config';

dotenv.config();

@Injectable()
export class MobileJwtStrategy extends PassportStrategy(Strategy, 'mobile-jwt') {
  constructor() {
    const { issuers, audience } = getJwtVerificationConfig(true);

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKeyProvider: createJwtSecretProvider(issuers),
      issuer: [...issuers, ...issuers.map((issuer) => `${issuer}/`)],
      audience,
      algorithms: ['RS256']
    });
  }

  validate(payload: JwtPayload): JwtPayload {
    const mobileClientId = process.env.KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID?.trim() || 'adeyaClient';
    if (mobileClientId !== payload.azp) {
      throw new UnauthorizedException('Authorization header contains an invalid token');
    }

    return payload;
  }
}
