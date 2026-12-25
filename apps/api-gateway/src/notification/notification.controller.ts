import { CustomExceptionFilter } from '@credebl/common/exception-handler';
import {
  Body,
  Controller,
  ForbiddenException,
  HttpStatus,
  Logger,
  Post,
  Query,
  Res,
  UseFilters,
  UseGuards
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExcludeEndpoint,
  ApiForbiddenResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse
} from '@nestjs/swagger';
import { UnauthorizedErrorDto } from '../dtos/unauthorized-error.dto';
import { ForbiddenErrorDto } from '../dtos/forbidden-error.dto';
import { ApiResponseDto } from '../dtos/apiResponse.dto';
import {
  RegisterHolderForNotificationDto,
  RegisterOrgWebhhookEndpointDto,
  SendNotificationDto
} from './dtos/notification.dto';
import { IResponse } from '@credebl/common/interfaces/response.interface';
import { Response } from 'express';
import { ResponseMessages } from '@credebl/common/response-messages';
import { NotificationService } from './notification.service';
import { ClientAccessGuard } from '../authz/guards/client-access-guard';
import { AuthGuard } from '@nestjs/passport';
import { OrgRolesGuard } from '../authz/guards/org-roles.guard';
import { Roles } from '../authz/decorators/roles.decorator';
import { OrgRoles } from 'libs/org-roles/enums';
import { ClientCodeOrgGuard } from './client-code-org.guard';

@Controller('notification')
@UseFilters(CustomExceptionFilter)
@ApiTags('notification')
@ApiUnauthorizedResponse({ description: 'Unauthorized', type: UnauthorizedErrorDto })
@ApiForbiddenResponse({ description: 'Forbidden', type: ForbiddenErrorDto })
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}
  private readonly logger = new Logger('NotificationController');

  /**
   * Register organization webhook endpoint
   * @param registerOrgWebhhookEndpointDto
   * @param res
   * @returns Stored notification data
   */
  @Post('/register/webhook-endpoint')
  @ApiExcludeEndpoint()
  @ApiBearerAuth()
  @UseGuards(AuthGuard('jwt'), OrgRolesGuard)
  @Roles(OrgRoles.OWNER, OrgRoles.ADMIN)
  @ApiOperation({
    summary: `Register organization webhook endpoint for notification`,
    description: `Register organization webhook endpoint for notification`
  })
  @ApiResponse({ status: HttpStatus.CREATED, description: 'Success', type: ApiResponseDto })
  async registerOrgWebhookEndpoint(
    @Body() registerOrgWebhhookEndpointDto: RegisterOrgWebhhookEndpointDto,
    @Res() res: Response,
    @Query('orgId') queryOrgId?: string
  ): Promise<Response> {
    // OrgRolesGuard checks the query orgId ahead of the body one, so both must name the same organization
    if (queryOrgId && queryOrgId !== registerOrgWebhhookEndpointDto.orgId) {
      throw new ForbiddenException(ResponseMessages.organisation.error.orgNotMatch);
    }

    const registerUserEndpoint =
      await this.notificationService.registerOrgWebhookEndpoint(registerOrgWebhhookEndpointDto);

    const finalResponse: IResponse = {
      statusCode: HttpStatus.CREATED,
      message: ResponseMessages.notification.success.register,
      data: registerUserEndpoint
    };
    return res.status(HttpStatus.CREATED).json(finalResponse);
  }

  /**
   * Send notification for holder
   * @param sendNotificationDto
   * @param res
   * @returns Get notification details
   */
  @Post('/')
  @ApiExcludeEndpoint()
  @ApiBearerAuth()
  @UseGuards(AuthGuard('jwt'), ClientCodeOrgGuard, OrgRolesGuard)
  @Roles(OrgRoles.OWNER, OrgRoles.ADMIN)
  @ApiOperation({
    summary: `Send notification for holder`,
    description: `Send notification for holder`
  })
  @ApiResponse({ status: HttpStatus.CREATED, description: 'Success', type: ApiResponseDto })
  async sendNotification(
    @Body() notificationRequestBody: SendNotificationDto,
    @Res() res: Response
  ): Promise<Response> {
    await this.notificationService.sendNotification(notificationRequestBody);

    // the webhook's response is not passed back: it would expose whatever the webhook URL serves
    const finalResponse: IResponse = {
      statusCode: HttpStatus.CREATED,
      message: ResponseMessages.notification.success.sendNotification
    };
    return res.status(HttpStatus.CREATED).json(finalResponse);
  }

  /**
   * Register holder notification
   * @param registerHolderForNotificationDto
   * @param res
   * @returns Stored notification data
   */
  @Post('/register/holder-notification')
  // @ApiExcludeEndpoint()
  @ApiBearerAuth()
  @UseGuards(AuthGuard('jwt'), ClientAccessGuard)
  @ApiOperation({
    summary: `Register holder for notification`,
    description: `Register holder for notification`
  })
  @ApiResponse({ status: HttpStatus.CREATED, description: 'Success', type: ApiResponseDto })
  async registerHolderNotification(
    @Body() registerHolderForNotificationDto: RegisterHolderForNotificationDto,
    @Res() res: Response
  ): Promise<Response> {
    const registerNotificationdata = await this.notificationService.registerHolderNotification(
      registerHolderForNotificationDto
    );

    const finalResponse: IResponse = {
      statusCode: HttpStatus.CREATED,
      message: ResponseMessages.holderNotification.success.register,
      data: registerNotificationdata
    };
    return res.status(HttpStatus.CREATED).json(finalResponse);
  }
}
