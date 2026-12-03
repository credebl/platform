import { Inject } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { BaseService } from 'libs/service/base.service';
import { CreateOrganizationDto } from './dtos/create-organization-dto';
import { BulkSendInvitationDto } from './dtos/send-invitation.dto';
import { UpdateUserRolesDto } from './dtos/update-user-roles.dto';
import { UpdateOrganizationDto } from './dtos/update-organization-dto';
import { organisation, user } from '@prisma/client';
import {
  IDidList,
  IGetOrgById,
  IGetOrganization,
  IOrgDidDetails
} from 'apps/organization/interfaces/organization.interface';
import { IOrgUsers } from 'apps/user/interfaces/user.interface';
import {
  IOrgCredentials,
  IOrganization,
  IOrganizationInvitations,
  IOrganizationDashboard,
  IDeleteOrganization,
  IOrgActivityCount,
  IGetAllOrgsPayload,
  IAllOrgsNameId,
  IOrgInvitation
} from '@credebl/common/interfaces/organization.interface';
import { ClientCredentialsDto } from './dtos/client-credentials.dto';
import { IAccessTokenData } from '@credebl/common/interfaces/interface';
import { PaginationDto } from '@credebl/common/dtos/pagination.dto';
import { IClientRoles } from '@credebl/client-registration/interfaces/client.interface';
import { GetAllOrganizationsDto } from './dtos/get-organizations.dto';
import { DidResolveSource } from './dtos/resolve-did.dto';
import { PrimaryDid } from './dtos/set-primary-did.dto';
import { NATSClient } from '@credebl/common/NATSClient';
import { ClientProxy } from '@nestjs/microservices';
import { ClientTokenDto } from './dtos/client-token.dto';

@Injectable()
export class OrganizationService extends BaseService {
  constructor(
    @Inject('NATS_CLIENT') private readonly serviceProxy: ClientProxy,
    private readonly natsClient: NATSClient
  ) {
    super('OrganizationService');
  }

  /**
   *
   * @param createOrgDto
   * @returns Organization creation Success
   */
  async createOrganization(
    createOrgDto: CreateOrganizationDto,
    userId: string,
    keycloakUserId: string
  ): Promise<organisation> {
    const payload = { createOrgDto, userId, keycloakUserId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'create-organization', payload);
  }

  /**
   *
   * @param primaryDidPayload
   * @returns Set Primary Did for organization
   */
  async setPrimaryDid(primaryDidPayload: PrimaryDid, orgId: string): Promise<organisation> {
    const { did, id } = primaryDidPayload;
    const payload = { did, orgId, id };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'set-primary-did', payload);
  }

  /**
   *
   * @param orgId
   * @param userId
   * @returns Orgnization client credentials
   */
  async createOrgCredentials(orgId: string, userId: string, keycloakUserId: string): Promise<IOrgCredentials> {
    const payload = { orgId, userId, keycloakUserId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'create-org-credentials', payload);
  }

  /**
   *
   * @param updateOrgDto
   * @returns Organization update Success
   */
  async updateOrganization(updateOrgDto: UpdateOrganizationDto, userId: string, orgId: string): Promise<organisation> {
    const payload = { updateOrgDto, userId, orgId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'update-organization', payload);
  }

  /**
   *
   * @param orgId
   * @returns Organization details with owner
   */
  async findOrganizationOwner(orgId: string): Promise<IOrganization> {
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-organization-owner', orgId);
  }

  /**
   *
   * @param
   * @returns Organizations details
   */

  async getOrganizations(organizationDto: GetAllOrganizationsDto, userId: string): Promise<IGetOrganization> {
    const payload = { userId, ...organizationDto };
    const fetchOrgs = await this.natsClient.sendNatsMessage(this.serviceProxy, 'get-organizations', payload);
    return fetchOrgs;
  }

  /**
   *
   * @param
   * @returns Public organizations list
   */
  async getPublicOrganizations(paginationDto: PaginationDto): Promise<IGetOrganization> {
    const payload = { ...paginationDto };
    const PublicOrg = this.natsClient.sendNatsMessage(this.serviceProxy, 'get-public-organizations', payload);
    return PublicOrg;
  }

  async getPublicProfile(orgSlug: string): Promise<IGetOrgById> {
    const payload = { orgSlug };
    try {
      return await this.natsClient.sendNatsMessage(this.serviceProxy, 'get-organization-public-profile', payload);
    } catch (error) {
      this.logger.error(`Error in get user:${JSON.stringify(error)}`);
    }
  }

  /**
   *
   * @param orgId
   * @returns Organization get Success
   */
  async getOrganization(orgId: string, userId: string): Promise<IGetOrgById> {
    const payload = { orgId, userId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-organization-by-id', payload);
  }

  async fetchOrgCredentials(orgId: string, userId: string): Promise<IOrgCredentials> {
    const payload = { orgId, userId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'fetch-org-client-credentials', payload);
  }

  /**
   *
   * @param orgId
   * @returns Invitations details
   */
  async getInvitationsByOrgId(orgId: string, pagination: PaginationDto): Promise<IOrganizationInvitations> {
    const { pageNumber, pageSize, search } = pagination;
    const payload = { orgId, pageNumber, pageSize, search };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-invitations-by-orgId', payload);
  }

  async getOrganizationDashboard(orgId: string, userId: string): Promise<IOrganizationDashboard> {
    const payload = { orgId, userId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-organization-dashboard', payload);
  }

  async getOrganizationActivityCount(orgId: string, userId: string): Promise<IOrgActivityCount> {
    const payload = { orgId, userId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-organization-activity-count', payload);
  }

  /**
   *
   * @param
   * @returns get organization roles
   */

  async getOrgRoles(orgId: string, user: user): Promise<IClientRoles[]> {
    const payload = { orgId, user };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-org-roles', payload);
  }

  /**
   *
   * @param sendInvitationDto
   * @returns Organization invitation creation Success
   */
  async createInvitation(
    bulkInvitationDto: BulkSendInvitationDto,
    userId: string,
    userEmail: string
    // eslint-disable-next-line camelcase
  ): Promise<IOrgInvitation[]> {
    const payload = { bulkInvitationDto, userId, userEmail };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'send-invitation', payload);
  }

  async registerOrgsMapUsers(): Promise<string> {
    const payload = {};
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'register-orgs-users-map', payload);
  }

  /**
   *
   * @param updateUserDto
   * @param userId
   * @returns User roles update response
   */
  async updateUserRoles(updateUserDto: UpdateUserRolesDto, userId: string): Promise<boolean> {
    const payload = { orgId: updateUserDto.orgId, roleIds: updateUserDto.orgRoleId, userId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'update-user-roles', payload);
  }

  async getOrgUsers(orgId: string, paginationDto: PaginationDto): Promise<IOrgUsers> {
    const { pageNumber, pageSize, search } = paginationDto;
    const payload = { orgId, pageNumber, pageSize, search };

    return this.natsClient.sendNatsMessage(this.serviceProxy, 'fetch-organization-user', payload);
  }

  async getDidList(orgId: string, includeArchived = false): Promise<IDidList[]> {
    const payload = { orgId, includeArchived };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'fetch-organization-dids', payload);
  }

  async getDidDetails(orgId: string, did: string): Promise<IOrgDidDetails> {
    const payload = { orgId, did };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'fetch-organization-did-details', payload);
  }

  async resolveDid(orgId: string, did: string, source: DidResolveSource = 'local'): Promise<object> {
    const payload = { orgId, did, source };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'resolve-did', payload);
  }

  async getDidKms(orgId: string, did: string): Promise<object> {
    const payload = { orgId, did };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-did-kms', payload);
  }

  async setDidArchived(orgId: string, did: string, isArchived: boolean): Promise<IDidList> {
    const payload = { orgId, did, isArchived };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'set-organization-did-archived', payload);
  }

  async deleteDid(orgId: string, did: string): Promise<string> {
    const payload = { orgId, did };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'delete-organization-did', payload);
  }

  async getOrgPofile(orgId: string): Promise<organisation> {
    const payload = { orgId };

    return this.natsClient.sendNatsMessage(this.serviceProxy, 'fetch-organization-profile', payload);
  }

  async deleteOrganization(orgId: string, user: user): Promise<IDeleteOrganization> {
    const payload = { orgId, user };

    return this.natsClient.sendNatsMessage(this.serviceProxy, 'delete-organization', payload);
  }

  async deleteOrgClientCredentials(orgId: string, user: user): Promise<string> {
    const payload = { orgId, user };

    return this.natsClient.sendNatsMessage(this.serviceProxy, 'delete-org-client-credentials', payload);
  }

  async deleteOrganizationInvitation(orgId: string, invitationId: string): Promise<boolean> {
    const payload = { orgId, invitationId };
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'delete-organization-invitation', payload);
  }

  async clientLoginCredentials(clientCredentialsDto: ClientCredentialsDto): Promise<IAccessTokenData> {
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'authenticate-client-credentials', clientCredentialsDto);
  }

  getBase64Image(base64Image: string): Buffer {
    const base64Data = base64Image.replace(/^data:image\/\w+;base64,/, '');
    const imageBuffer = Buffer.from(base64Data, 'base64');
    return imageBuffer;
  }
  async generateClientApiToken(clientTokenDto: ClientTokenDto): Promise<{ token: string }> {
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'generate-client-api-token', clientTokenDto);
  }

  async getEcosystemIdsByTenantId(tenantId: string): Promise<string[]> {
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-ecosystem-ids-by-tenant-id', { tenantId });
  }

  async getAllOrganizations(payload: IGetAllOrgsPayload): Promise<IAllOrgsNameId> {
    return this.natsClient.sendNatsMessage(this.serviceProxy, 'get-all-organizations', payload);
  }
}
