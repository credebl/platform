import * as dotenv from 'dotenv';

import { ExtractJwt, Strategy } from 'passport-jwt';
import { Injectable, UnauthorizedException } from '@nestjs/common';

import { PassportStrategy } from '@nestjs/passport';
import { trustedJwtOptions } from './jwt-issuer.util';
dotenv.config();

interface MobileJwtPayload {
  azp?: string;
  iss?: string;
  [key: string]: unknown;
}

@Injectable()
export class MobileJwtStrategy extends PassportStrategy(Strategy, 'mobile-jwt') {
  constructor() {
    super({
      ...trustedJwtOptions(),
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      algorithms: ['RS256']
    });
  }

  validate(payload: MobileJwtPayload): MobileJwtPayload {
    if ('adeyaClient' !== payload.azp) {
      throw new UnauthorizedException('Authorization header contains an invalid token');
    } else {
      return payload;
    }
  }
}
