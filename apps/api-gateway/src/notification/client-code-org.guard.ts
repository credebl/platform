import { BadRequestException, CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ResponseMessages } from '@credebl/common/response-messages';

/**
 * `clientCode` is the organisation id. Puts it where OrgRolesGuard looks first, so that the
 * organisation being checked is always the one the request acts on. Must run before OrgRolesGuard.
 */
@Injectable()
export class ClientCodeOrgGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const clientCode = request.body?.clientCode;

    if ('string' !== typeof clientCode || !clientCode.trim()) {
      throw new BadRequestException(ResponseMessages.organisation.error.invalidOrgId);
    }

    request.params.orgId = clientCode.trim();
    return true;
  }
}
