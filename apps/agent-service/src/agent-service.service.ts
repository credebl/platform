/* eslint-disable quotes */
/* eslint-disable @typescript-eslint/explicit-module-boundary-types */
/* eslint-disable yoda */
/* eslint-disable no-useless-catch */
/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable camelcase */
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException
} from '@nestjs/common';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import * as dotenv from 'dotenv';
import { map } from 'rxjs/operators';
dotenv.config();
import {
  IGetCredDefAgentRedirection,
  IConnectionDetails,
  IUserRequestInterface,
  IAgentSpinupDto,
  IStoreOrgAgentDetails,
  ITenantCredDef,
  ITenantDto,
  ITenantSchema,
  IWalletProvision,
  ISendProofRequestPayload,
  IIssuanceCreateOffer,
  IOutOfBandCredentialOffer,
  ICreateTenant,
  IAgentStatus,
  ICreateOrgAgent,
  IOrgAgent,
  IOrgAgentsResponse,
  IProofPresentation,
  IAgentProofRequest,
  IPresentation,
  IReceiveInvitationUrl,
  IReceiveInvitation,
  IQuestionPayload,
  IDidCreate,
  IDidKms,
  IDidX509Import,
  KMS_BACKENDS,
  IWallet,
  ITenantRecord,
  ICreateConnectionInvitation,
  IStoreAgent,
  AgentHealthData,
  IAgentStore,
  IAgentConfigure,
  OrgDid,
  IBasicMessage,
  WalletDetails,
  ILedger,
  IStoreOrgAgent,
  VerifyAuthorizationResponse
} from './interface/agent-service.interface';
import { AgentSpinUpStatus, AgentType, DidMethod, Ledgers, OrgAgentType, PromiseResult } from '@credebl/enum/enum';
import { AgentServiceRepository } from './repositories/agent-service.repository';
import { Prisma, RecordType, ledgers, org_agents, organisation, platform_config, user } from '@prisma/client';
import { CommonConstants } from '@credebl/common/common.constant';
import { encryptSecret } from '@credebl/common/crypto.helper';
import { CommonService, stringifyForLog } from '@credebl/common';
import { GetSchemaAgentRedirection } from 'apps/ledger/src/schema/schema.interface';
import { ResponseMessages } from '@credebl/common/response-messages';
import { Socket, io } from 'socket.io-client';
import { WebSocketGateway } from '@nestjs/websockets';
import * as retry from 'async-retry';
import { Cache } from 'cache-manager';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ledgerName } from '@credebl/common/cast.helper';
import { InvitationMessage } from '@credebl/common/interfaces/agent-service.interface';
import { UserActivityRepository } from 'libs/user-activity/repositories';
import { PrismaService } from '@credebl/prisma-service';
import { from } from 'rxjs';
import { NATSClient } from '@credebl/common/NATSClient';
import { SignDataDto } from '../../api-gateway/src/agent-service/dto/agent-service.dto';
import { IVerificationMethod } from 'apps/organization/interfaces/organization.interface';
import { getAgentUrl } from '@credebl/common/common.utils';
import { didDocumentsMatch } from './did-document.util';
import {
  IX509ImportCertificateOptionsDto,
  x509CertificateDecodeDto,
  X509CreateCertificateOptions
} from '@credebl/common/interfaces/x509.interface';
import { CreateVerifier, UpdateVerifier } from '@credebl/common/interfaces/oid4vp-verification';
@Injectable()
@WebSocketGateway()
export class AgentServiceService {
  private static readonly STALE_WALLET_STUB_MS = 15 * 60 * 1000;
  private readonly logger = new Logger('AgentServiceService');

  constructor(
    private readonly agentServiceRepository: AgentServiceRepository,
    private readonly prisma: PrismaService,
    private readonly commonService: CommonService,
    @Inject('NATS_CLIENT') private readonly agentServiceProxy: ClientProxy,
    // TODO: Remove duplicate, unused variable
    @Inject(CACHE_MANAGER) private cacheService: Cache,
    private readonly userActivityRepository: UserActivityRepository,
    private readonly natsClient: NATSClient
  ) {}

  async ReplaceAt(input, search, replace, start, end): Promise<string> {
    return input.slice(0, start) + input.slice(start, end).replace(search, replace) + input.slice(end);
  }

  async getAgentDetails(orgId: string): Promise<org_agents> {
    try {
      const agentDetails = await this.agentServiceRepository.getAgentDetailsByOrgId(orgId);
      return agentDetails;
    } catch (error) {
      this.logger.error(`in getAgentDetails ::: ${JSON.stringify(error)}`);
      throw new RpcException(error.response ?? error);
    }
  }

  /**
   * Spinup the agent by organization
   * @param agentSpinupDto
   * @param user
   * @returns Get agent status
   */
  async walletProvision(
    agentSpinupDto: IAgentSpinupDto,
    user: IUserRequestInterface
  ): Promise<{
    agentSpinupStatus: AgentSpinUpStatus;
  }> {
    let agentProcess: ICreateOrgAgent;
    try {
      await this.provisionWallet(agentSpinupDto, user);
      return { agentSpinupStatus: AgentSpinUpStatus.DID_CREATED };
    } catch (error) {
      void this.handleErrorOnWalletProvision(agentSpinupDto, error, agentProcess);
      throw new RpcException(error.response ?? error);
    }
  }

  private async provisionWallet(agentSpinupDto: IAgentSpinupDto, user: IUserRequestInterface): Promise<void> {
    let platformAdminUser;
    let userId: string;
    let agentProcess: ICreateOrgAgent;
    let getOrgAgent;
    try {
      const [platformConfig, getAgentType, ledgerIdData] = await Promise.all([
        this.agentServiceRepository.getPlatformConfigDetails(),
        this.agentServiceRepository.getAgentTypeDetails(),
        this.agentServiceRepository.getLedgerDetails(
          // TODO: Do we want to get first element from ledgerName
          agentSpinupDto.ledgerName ? agentSpinupDto.ledgerName : [Ledgers.Indicio_Demonet]
        )
      ]);

      let orgData;
      if (!user?.userId && agentSpinupDto?.platformAdminEmail) {
        // Get Platform admin user by platform admin email
        platformAdminUser = await this.agentServiceRepository.getPlatfomAdminUser(agentSpinupDto?.platformAdminEmail);

        userId = platformAdminUser?.id;
      } else {
        userId = user?.id;
      }

      // Get platform org
      const platformAdminOrgDetails = await this.agentServiceRepository.getPlatfomOrg(agentSpinupDto?.orgName);

      if (agentSpinupDto.orgId) {
        // Get organization details
        getOrgAgent = await this.agentServiceRepository.getAgentDetails(agentSpinupDto.orgId);

        // Get organization data by orgId
        orgData = await this.agentServiceRepository.getOrgDetails(agentSpinupDto.orgId);
      } else {
        // Get platform organization details
        getOrgAgent = await this.agentServiceRepository.getAgentDetails(platformAdminOrgDetails);

        // Get platform organization data by orgId
        orgData = await this.agentServiceRepository.getOrgDetails(platformAdminOrgDetails);
      }

      agentSpinupDto.ledgerId = agentSpinupDto.ledgerId?.length
        ? agentSpinupDto.ledgerId
        : ledgerIdData.map((ledger) => ledger?.id);

      // Get genesis URL and ledger details
      const ledgerDetails = await this.agentServiceRepository.getGenesisUrl(agentSpinupDto.ledgerId);

      if (
        AgentSpinUpStatus.WALLET_CREATED === getOrgAgent?.agentSpinUpStatus ||
        AgentSpinUpStatus.DID_CREATED === getOrgAgent?.agentSpinUpStatus
      ) {
        throw new BadRequestException(ResponseMessages.agent.error.walletAlreadyCreated, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.badRequest
        });
      }

      if (!agentSpinupDto.orgId) {
        if (platformAdminOrgDetails) {
          agentSpinupDto.orgId = platformAdminOrgDetails;
        }
      }

      agentSpinupDto.agentType = agentSpinupDto.agentType || getAgentType;
      agentSpinupDto.tenant = agentSpinupDto.tenant || false;
      agentSpinupDto.ledgerName = agentSpinupDto.ledgerName?.length
        ? agentSpinupDto.ledgerName
        : [Ledgers.Indicio_Demonet];

      // Invoke function for validate platform configuration
      this.validatePlatformConfig(platformConfig);

      const externalIp = platformConfig?.externalIp;
      const inboundEndpoint = platformConfig?.inboundEndpoint !== 'false' ? platformConfig?.inboundEndpoint : '';
      const apiEndpoint = platformConfig?.apiEndpoint;

      // Create payload for the wallet create and store payload
      const walletProvisionPayload = await this.prepareWalletProvisionPayload(
        agentSpinupDto,
        externalIp,
        apiEndpoint,
        inboundEndpoint,
        ledgerDetails,
        orgData
      );

      // Socket connection
      const socket: Socket = await this.initSocketConnection(`${process.env.SOCKET_HOST}`);
      this.emitAgentSpinupInitiatedEvent(agentSpinupDto, socket);

      const agentSpinUpStatus = AgentSpinUpStatus.WALLET_CREATED;
      agentProcess = await this.createOrgAgent(agentSpinUpStatus, userId, agentSpinupDto.orgId);

      // Credo agent spin-up
      void this._agentSpinup(
        walletProvisionPayload,
        agentSpinupDto,
        platformConfig?.sgApiKey,
        orgData,
        user,
        socket,
        agentSpinupDto.ledgerId,
        agentProcess
      );
    } catch (error) {
      void this.handleErrorOnWalletProvision(agentSpinupDto, error, agentProcess);
      throw error;
    }
  }

  async agentConfigure(agentConfigureDto: IAgentConfigure, user: IUserRequestInterface): Promise<IStoreAgent> {
    try {
      const { agentEndpoint, apiKey, did, walletName, orgId } = agentConfigureDto;
      const { id: userId } = user;
      const orgExist = await this.agentServiceRepository.getAgentDetails(orgId);
      if (orgExist) {
        throw new ConflictException(ResponseMessages.agent.error.alreadySpinUp);
      }

      if (!agentEndpoint) {
        throw new BadRequestException(ResponseMessages.agent.error.agentEndpointRequired);
      }

      const { isInitialized } = await this.getAgentHealthData(agentEndpoint, apiKey);
      if (!isInitialized) {
        throw new BadRequestException(ResponseMessages.agent.error.agentSpinupError);
      }

      const [agentsTypeId, encryptedToken, orgAgentTypeId] = await Promise.allSettled([
        this.agentServiceRepository.getAgentTypeDetails(),
        this.tokenEncryption(apiKey),
        this.agentServiceRepository.getOrgAgentTypeDetails(OrgAgentType.DEDICATED)
      ]).then((results) => {
        const fulfilledValues = results.map((result) => (result.status === 'fulfilled' ? result.value : null));
        const rejectedIndices = results
          .map((result, index) => (result.status === 'rejected' ? index : -1))
          .filter((index) => index !== -1);

        rejectedIndices.forEach((index) => {
          switch (index) {
            case 0:
              throw new Error(ResponseMessages.agent.error.failedAgentType);
            case 1:
              throw new Error(ResponseMessages.agent.error.failedApiKey);
            case 2:
              throw new Error(ResponseMessages.agent.error.failedOrganization);
            default:
              throw new Error(ResponseMessages.agent.error.promiseReject);
          }
        });

        return fulfilledValues.filter((value) => value !== null);
      });

      const storeAgentConfig = await this.agentServiceRepository.storeOrgAgentDetails({
        did,
        isDidPublic: true,
        agentSpinUpStatus: AgentSpinUpStatus.DID_CREATED,
        walletName,
        agentsTypeId,
        orgId,
        agentEndPoint: agentEndpoint,
        orgAgentTypeId,
        apiKey: encryptedToken,
        userId
      });

      // The connection invitation is created on demand via POST /orgs/:orgId/connections
      return storeAgentConfig;
    } catch (error) {
      this.logger.error(`Error Agent configure ::: ${JSON.stringify(error)}`);
      throw new RpcException(error.response ?? error);
    }
  }

  private async getAgentHealthData(agentEndpoint: string, apiKey: string): Promise<AgentHealthData> {
    try {
      return await this.commonService
        .httpGet(`${agentEndpoint}${CommonConstants.URL_AGENT_STATUS}`, {
          headers: { authorization: apiKey }
        })
        .then((response) => response);
    } catch (error) {
      throw error;
    }
  }

  validatePlatformConfig(platformConfig: platform_config): void {
    if (!platformConfig) {
      this.logger.error(`Platform configuration is missing or invalid`);
      throw new BadRequestException(ResponseMessages.agent.error.platformConfiguration, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.badRequest
      });
    }

    if (!platformConfig.apiEndpoint) {
      this.logger.error(`API endpoint is missing in the platform configuration`);
      throw new BadRequestException(ResponseMessages.agent.error.apiEndpoint, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.badRequest
      });
    }

    if (!platformConfig.externalIp) {
      this.logger.error(`External IP is missing in the platform configuration`);
      throw new BadRequestException(ResponseMessages.agent.error.externalIp, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.badRequest
      });
    }

    if (typeof platformConfig.externalIp !== 'string') {
      this.logger.error(`External IP must be a string`);
      throw new BadRequestException(ResponseMessages.agent.error.externalIp, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.badRequest
      });
    }
  }

  validateAgentProcess(agentProcess: ICreateOrgAgent): void {
    try {
      if (!agentProcess) {
        this.logger.error(`Agent process is invalid or not in a completed state`);
        throw new BadRequestException(ResponseMessages.agent.error.externalIp, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.badRequest
        });
      }
    } catch (error) {
      this.logger.error(`Error validating agent process: ${error.message}`);
      throw error;
    }
  }

  emitAgentSpinupInitiatedEvent(agentSpinupDto: IAgentSpinupDto, socket: Socket): void {
    try {
      if (agentSpinupDto.clientSocketId) {
        socket.emit('agent-spinup-process-initiated', { clientId: agentSpinupDto.clientSocketId });
        // Log or perform other actions after emitting the event
        this.logger.log(`Agent spinup initiated event emitted for orgId ${agentSpinupDto.orgId}`);
      }
    } catch (error) {
      this.logger.error(`Error emitting agent-spinup-initiated event: ${error.message}`);
      throw error;
    }
  }

  async prepareWalletProvisionPayload(
    agentSpinupDto: IAgentSpinupDto,
    externalIp: string,
    apiEndpoint: string,
    inboundEndpoint: string,
    ledgerDetails: ledgers[],
    orgData: organisation
  ): Promise<IWalletProvision> {
    const ledgerArray = ledgerDetails.map((ledger) => ({
      genesisTransactions: ledger.poolConfig,
      indyNamespace: ledger.indyNamespace
    }));

    // Provisioning passes arguments directly; keep the ledger payload as valid JSON.
    const indyLedger = JSON.stringify(ledgerArray);

    const walletProvisionPayload: IWalletProvision = {
      orgId: orgData?.id,
      externalIp,
      walletName: agentSpinupDto?.walletName,
      walletPassword: agentSpinupDto?.walletPassword,
      seed: agentSpinupDto?.seed,
      webhookEndpoint: apiEndpoint,
      walletStorageHost: process.env.WALLET_STORAGE_HOST || '',
      walletStoragePort: process.env.WALLET_STORAGE_PORT || '',
      walletStorageUser: process.env.WALLET_STORAGE_USER || '',
      walletStoragePassword: process.env.WALLET_STORAGE_PASSWORD || '',
      inboundEndpoint,
      containerName: orgData.name.split(' ').join('_'),
      agentType: AgentType.AFJ,
      orgName: orgData?.name,
      indyLedger,
      credoImage: process.env.AFJ_VERSION || '',
      protocol: process.env.AGENT_PROTOCOL || '',
      tenant: agentSpinupDto.tenant || false,
      apiKey: process.env.AGENT_API_KEY
    };
    return walletProvisionPayload;
  }

  async initSocketConnection(socketHost: string): Promise<Socket> {
    const socket = io(socketHost, {
      reconnection: true,
      reconnectionDelay: 5000,
      reconnectionAttempts: Infinity,
      autoConnect: true,
      transports: ['websocket']
    });

    return socket;
  }

  async createOrgAgent(agentSpinUpStatus: AgentSpinUpStatus, userId: string, orgId: string): Promise<ICreateOrgAgent> {
    try {
      const agentProcess = await this.agentServiceRepository.createOrgAgent(agentSpinUpStatus, userId, orgId);
      this.logger.log(`Organization agent created with status: ${agentSpinUpStatus}`);
      return agentProcess;
    } catch (error) {
      this.logger.error(`Error creating organization agent: ${error.message}`);
      throw error;
    }
  }

  private async handleErrorOnWalletProvision(
    agentSpinupDto: IAgentSpinupDto,
    error: Error,
    agentProcess: ICreateOrgAgent
  ): Promise<void> {
    if (agentProcess) {
      const socket = await this.initSocketConnection(`${process.env.SOCKET_HOST}`);

      if (agentSpinupDto.clientSocketId) {
        void this.emitErrorInWalletCreationEvent(agentSpinupDto, socket, error);
      }
      void this.agentServiceRepository.removeOrgAgent(agentProcess?.id);
      this.logger.error(`Error in Agent spin up: ${JSON.stringify(error)}`);
    }
  }

  async emitErrorInWalletCreationEvent(agentSpinupDto: IAgentSpinupDto, socket: Socket, error: Error): Promise<void> {
    try {
      socket.emit('error-in-wallet-creation-process', { clientId: agentSpinupDto.clientSocketId, error });
      this.logger.error(`Error in wallet creation process emitted for orgId ${agentSpinupDto.orgId}: ${error.message}`);
    } catch (emitError) {
      this.logger.error(`Error emitting error-in-wallet-creation-process event: ${emitError.message}`);
      throw emitError;
    }
  }

  async _agentSpinup(
    walletProvisionPayload: IWalletProvision,
    agentSpinupDto: IAgentSpinupDto,
    orgApiKey: string,
    orgData: organisation,
    user: IUserRequestInterface,
    socket: Socket,
    ledgerId: string[],
    agentProcess: ICreateOrgAgent
  ): Promise<void> {
    let ledgerIdData;

    try {
      if (agentSpinupDto.method !== DidMethod.KEY && agentSpinupDto.method !== DidMethod.WEB) {
        const { network } = agentSpinupDto;
        const ledger = await ledgerName(network);
        const ledgerList = await this._getALlLedgerDetails();
        if (!ledgerList) {
          throw new BadRequestException(ResponseMessages.agent.error.invalidLedger, {
            cause: new Error(),
            description: ResponseMessages.errorMessages.notFound
          });
        }

        const isLedgerExist = ledgerList.find((existingLedgers) => existingLedgers.name === ledger);
        if (!isLedgerExist) {
          throw new BadRequestException(ResponseMessages.agent.error.invalidLedger, {
            cause: new Error(),
            description: ResponseMessages.errorMessages.notFound
          });
        }

        ledgerIdData = await this.agentServiceRepository.getLedgerDetails(ledger);
      }
      /**
       * Invoke wallet create and provision with agent
       */
      const agentDetails = await this._walletProvision(walletProvisionPayload);
      if (!agentDetails) {
        this.logger.error(`Agent not able to spin-up`);
        throw new BadRequestException(ResponseMessages.agent.error.notAbleToSpinup, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.badRequest
        });
      }
      const agentEndPoint = `${process.env.API_GATEWAY_PROTOCOL}://${agentDetails.agentEndPoint}`;
      /**
       * Socket connection
       */
      const socket = await this.initSocketConnection(`${process.env.SOCKET_HOST}`);

      if (agentEndPoint && agentSpinupDto.clientSocketId) {
        socket.emit('agent-spinup-process-completed', { clientId: agentSpinupDto.clientSocketId });
        socket.emit('did-publish-process-initiated', { clientId: agentSpinupDto.clientSocketId });
        socket.emit('invitation-url-creation-started', { clientId: agentSpinupDto.clientSocketId });
      }
      const apiKey = process.env.AGENT_API_KEY;
      const agentBaseWalletToken = await this.commonService.getBaseAgentToken(agentDetails.agentEndPoint, apiKey);
      if (!agentBaseWalletToken) {
        throw new BadRequestException(ResponseMessages.agent.error.baseWalletToken, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.badRequest
        });
      }
      const encryptedToken = await this.tokenEncryption(agentBaseWalletToken);
      const agentPayload: IStoreOrgAgentDetails = {
        agentEndPoint,
        seed: agentSpinupDto.seed,
        apiKey: encryptedToken,
        agentsTypeId: agentSpinupDto?.agentType,
        orgId: orgData.id,
        walletName: agentSpinupDto.walletName,
        clientSocketId: agentSpinupDto.clientSocketId,
        method: agentSpinupDto.method,
        role: agentSpinupDto.role,
        network: agentSpinupDto.network,
        keyType: agentSpinupDto.keyType,
        ledgerId: ledgerIdData ? ledgerIdData.map((item) => item.id) : null,
        did: agentSpinupDto.did,
        id: agentProcess?.id
      };
      /**
       * Store organization agent details
       */
      const storeAgentDetails = await this._storeOrgAgentDetails(agentPayload);
      if (storeAgentDetails) {
        if (agentSpinupDto.clientSocketId) {
          socket.emit('did-publish-process-completed', { clientId: agentSpinupDto.clientSocketId });
        }

        if (agentSpinupDto.clientSocketId) {
          socket.emit('invitation-url-creation-success', { clientId: agentSpinupDto.clientSocketId });
        }
      } else {
        this.logger.error(`Agent not able to spin-up`);
        throw new BadRequestException(ResponseMessages.agent.error.notAbleToSpinup, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.badRequest
        });
      }
    } catch (error) {
      if (agentSpinupDto.clientSocketId) {
        socket.emit('error-in-wallet-creation-process', { clientId: agentSpinupDto.clientSocketId, error });
      }

      if (agentProcess && agentProcess?.id) {
        /**
         * If getting error remove organization agent
         */
        await this.agentServiceRepository.removeOrgAgent(agentProcess?.id);
      }
      this.logger.error(`[_agentSpinup] - Error in Agent spin up : ${JSON.stringify(error)}`);
    }
  }

  async _storeOrgAgentDetails(payload: IStoreOrgAgentDetails): Promise<object> {
    try {
      const orgAgentTypeId = await this.agentServiceRepository.getOrgAgentTypeDetails(OrgAgentType.DEDICATED);
      /**
       * Organization storage data
       */
      const storeOrgAgentData = this._buildStoreOrgAgentData(payload, `${orgAgentTypeId}`);
      /**
       * Store org agent details
       */
      const storeAgentDid = await this.agentServiceRepository.storeOrgAgentDetails(storeOrgAgentData);
      return storeAgentDid;
    } catch (error) {
      await this._handleError(payload, error);
      throw error;
    }
  }

  private _buildStoreOrgAgentData(payload: IStoreOrgAgentDetails, orgAgentTypeId: string): IStoreOrgAgentDetails {
    return {
      did: '',
      verkey: '',
      isDidPublic: true,
      agentSpinUpStatus: AgentSpinUpStatus.DID_CREATED,
      walletName: payload.walletName,
      agentsTypeId: payload.agentsTypeId,
      orgId: payload.orgId,
      agentEndPoint: payload.agentEndPoint,
      agentId: payload.agentId,
      orgAgentTypeId,
      ledgerId: payload.ledgerId,
      id: payload.id,
      apiKey: payload.apiKey
    };
  }

  private async _handleError(payload: IStoreOrgAgentDetails, error: Error): Promise<void> {
    if (payload.clientSocketId) {
      const socket = await io(`${process.env.SOCKET_HOST}`, {
        reconnection: true,
        reconnectionDelay: 5000,
        reconnectionAttempts: Infinity,
        autoConnect: true,
        transports: ['websocket']
      });
      socket.emit('error-in-wallet-creation-process', { clientId: payload.clientSocketId, error });
    }

    if (payload && payload?.id) {
      void this.agentServiceRepository.removeOrgAgent(payload?.id);
    }

    this.logger.error(`[_storeOrgAgentDetails] - Error in store agent details : ${JSON.stringify(error)}`);
  }

  async _retryAgentSpinup(
    agentUrl: string,
    apiKey: string,
    agentApiState: string,
    seed: string,
    keyType: string,
    method: string,
    network: string,
    role: string,
    did: string
  ): Promise<object> {
    const retryOptions = {
      retries: 10
    };
    try {
      const getDcryptedToken = await this.commonService.decryptPassword(apiKey);
      return retry(async () => {
        if (agentApiState === 'write-did') {
          return this.commonService.httpPost(
            agentUrl,
            { seed, keyType, method, network, role, did },
            { headers: { authorization: getDcryptedToken } }
          );
        } else if (agentApiState === 'get-did-doc') {
          return this.commonService.httpGet(agentUrl, { headers: { authorization: getDcryptedToken } });
        }
      }, retryOptions);
    } catch (error) {
      throw error;
    }
  }

  async _createConnectionInvitation(orgId: string, user: IUserRequestInterface, label: string): Promise<object> {
    try {
      const pattern = {
        cmd: 'create-connection-invitation'
      };
      const payload = { createOutOfBandConnectionInvitation: { orgId, user, label } };
      const result = await this.natsClient.send<object>(this.agentServiceProxy, pattern, payload);
      return result;
    } catch (error) {
      this.logger.error(`[natsCall] - error in create-connection in wallet provision : ${JSON.stringify(error)}`);
      throw new RpcException(error?.response ? error.response : error);
    }
  }

  async _getALlLedgerDetails(): Promise<ILedger[]> {
    try {
      const pattern = {
        cmd: 'get-all-ledgers'
      };
      const payload = {};
      const result = await this.natsClient.send<ILedger[]>(this.agentServiceProxy, pattern, payload);
      return result;
    } catch (error) {
      this.logger.error(`[natsCall] - error in while fetching all the ledger details : ${JSON.stringify(error)}`);
      throw new RpcException(error?.response ? error.response : error);
    }
  }

  async _walletProvision(payload: IWalletProvision): Promise<Partial<IStoreOrgAgent>> {
    try {
      const pattern = {
        cmd: 'wallet-provisioning'
      };
      const result = await this.natsClient.send<Partial<IStoreOrgAgent>>(this.agentServiceProxy, pattern, payload);
      return result;
    } catch (error) {
      this.logger.error(`[natsCall] - error in wallet provision : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  /**
   * A shared wallet record that was reserved (status WALLET_CREATED) but never completed has no agent type,
   * tenant or key. Only treat it as stale after a grace period so an attempt still in flight is not removed.
   */
  private isStaleWalletStub(orgAgent: IOrgAgent | null | undefined): boolean {
    if (!orgAgent?.id || AgentSpinUpStatus.WALLET_CREATED !== orgAgent.agentSpinUpStatus) {
      return false;
    }
    const isIncomplete = !orgAgent.orgAgentTypeId && !orgAgent.tenantId;
    const ageMs = Date.now() - new Date(orgAgent.createDateTime).getTime();
    return isIncomplete && ageMs > AgentServiceService.STALE_WALLET_STUB_MS;
  }

  /**
   * Decrypts the platform admin agent api key, failing with an actionable message when it is missing or unreadable
   */
  private async getPlatformAdminApiKey(platformAdminSpinnedUp: IOrgAgentsResponse): Promise<string> {
    const encryptedKey = platformAdminSpinnedUp?.org_agents?.[0]?.apiKey;
    if (!encryptedKey) {
      throw new BadRequestException(ResponseMessages.agent.error.platformAdminApiKeyInvalid);
    }
    try {
      return await this.commonService.decryptPassword(encryptedKey);
    } catch (error) {
      this.logger.error(`Platform admin agent api key could not be decrypted: ${error?.message}`);
      throw new BadRequestException(ResponseMessages.agent.error.platformAdminApiKeyInvalid);
    }
  }

  /**
   * Create tenant (Shared agent)
   * @param payload
   * @param user
   * @returns Get agent status
   */
  async createTenant(payload: ITenantDto, user: IUserRequestInterface): Promise<IStoreOrgAgentDetails> {
    try {
      const getOrgAgent = await this.agentServiceRepository.getAgentDetails(payload.orgId);

      // A previous attempt failed after reserving the row and never completed: remove it so the wallet can be retried.
      // The removal is conditional, so a record completed in the meantime is kept and reported as already created.
      let removedStaleStub = false;
      if (this.isStaleWalletStub(getOrgAgent)) {
        this.logger.warn(`Removing stale incomplete wallet record for org ${payload.orgId}`);
        removedStaleStub = 0 < (await this.agentServiceRepository.removeIncompleteOrgAgent(getOrgAgent.id));
      }

      if (!removedStaleStub && AgentSpinUpStatus.WALLET_CREATED === getOrgAgent?.agentSpinUpStatus) {
        this.logger.error(`Your wallet is already created.`);
        throw new ConflictException(ResponseMessages.agent.error.walletAlreadyCreated, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.conflict
        });
      }
      // Create tenant
      const createdTenant = await this._createTenant(payload, user);
      return createdTenant;
    } catch (error) {
      this.logger.error(`error in create tenant : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  /**
   * Create tenant (Shared agent)
   * @param payload
   * @param user
   * @returns Get agent status
   */
  async _createTenant(payload: ITenantDto, user: IUserRequestInterface): Promise<IStoreOrgAgentDetails> {
    let agentProcess;
    let ledgerIdData = [];
    try {
      let ledger;
      const { network } = payload;
      if (network) {
        ledger = await ledgerName(network);
      } else {
        ledger = Ledgers.Not_Applicable;
      }

      const ledgerList = await this._getALlLedgerDetails();
      if (!ledgerList) {
        throw new BadRequestException(ResponseMessages.agent.error.invalidLedger, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }
      const isLedgerExist = ledgerList.find((existingLedgers) => existingLedgers.name === ledger);
      if (!isLedgerExist) {
        throw new BadRequestException(ResponseMessages.agent.error.invalidLedger, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }
      ledgerIdData = await this.agentServiceRepository.getLedgerDetails(ledger);

      const agentSpinUpStatus = AgentSpinUpStatus.WALLET_CREATED;

      // Create and stored agent details
      agentProcess = await this.agentServiceRepository.createOrgAgent(agentSpinUpStatus, user?.id, payload.orgId);

      // Get platform admin details
      const platformAdminSpinnedUp = await this.getPlatformAdminAndNotify(payload.clientSocketId);

      if (!platformAdminSpinnedUp?.org_agents?.[0]) {
        throw new BadRequestException(ResponseMessages.agent.error.platformAdminApiKeyInvalid);
      }

      payload.endpoint = platformAdminSpinnedUp.org_agents[0].agentEndPoint;
      // Create tenant wallet
      const tenantDetails = await this.createTenantAndNotify(payload, platformAdminSpinnedUp);

      if (!tenantDetails?.walletResponseDetails?.id) {
        this.logger.error(`Error in getting wallet id and wallet did`);
        throw new NotFoundException(ResponseMessages.agent.error.notAbleToSpinUpAgent, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }

      if (AgentSpinUpStatus.DID_CREATED !== platformAdminSpinnedUp.org_agents[0].agentSpinUpStatus) {
        this.logger.error(`Platform-admin agent is not spun-up`);
        throw new NotFoundException(ResponseMessages.agent.error.platformAdminNotAbleToSpinp, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }
      // Get shared agent type
      const orgAgentTypeId = await this.agentServiceRepository.getOrgAgentTypeDetails(OrgAgentType.SHARED);
      // Get agent type details
      const agentTypeId = await this.agentServiceRepository.getAgentTypeId(AgentType.AFJ);
      const storeOrgAgentData: IStoreOrgAgentDetails = {
        agentSpinUpStatus: AgentSpinUpStatus.WALLET_CREATED,
        agentsTypeId: agentTypeId,
        orgId: payload.orgId,
        agentEndPoint: platformAdminSpinnedUp.org_agents[0].agentEndPoint,
        orgAgentTypeId,
        tenantId: tenantDetails.walletResponseDetails['id'],
        walletName: payload.label,
        id: agentProcess?.id,
        apiKey: await this.commonService.dataEncryption(tenantDetails.walletResponseDetails['token'])
      };

      void this.notifyClientSocket('agent-spinup-process-completed', payload.clientSocketId);

      const orgAgentDetails = await this.agentServiceRepository.storeOrgAgentDetails(storeOrgAgentData);

      // The connection invitation is not created here: it is created on demand via
      // POST /orgs/:orgId/connections once the wallet is ready, so a failure there cannot block wallet setup.
      return orgAgentDetails;
    } catch (error) {
      if (agentProcess?.id) {
        // The record reserved above was never completed: remove it so the organization can retry
        await this.agentServiceRepository.removeIncompleteOrgAgent(agentProcess.id).catch((removeError) => {
          this.logger.error(`Unable to remove incomplete wallet record ${agentProcess.id}: ${removeError?.message}`);
        });
      }
      void this.handleError(error, payload.clientSocketId);
      throw error;
    }
  }

  /**
   * Create wallet
   * @param payload
   * @returns wallet details
   */
  async createWallet(payload: IWallet): Promise<ITenantRecord> {
    try {
      const platformAdminSpinnedUp = await this.agentServiceRepository.platformAdminAgent(
        CommonConstants.PLATFORM_ADMIN_ORG
      );

      const getPlatformAgentEndPoint = platformAdminSpinnedUp?.org_agents?.[0]?.agentEndPoint;
      const getDcryptedToken = await this.getPlatformAdminApiKey(platformAdminSpinnedUp);

      const { label } = payload;
      const createTenantOptions = {
        config: { label }
      };

      const tenantDetails = await this.commonService.httpPost(
        `${getPlatformAgentEndPoint}${CommonConstants.URL_SHAGENT_CREATE_TENANT}`,
        createTenantOptions,
        { headers: { authorization: getDcryptedToken } }
      );

      return tenantDetails;
    } catch (error) {
      this.logger.error(`error in create wallet : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  /**
   * Creates a single-use key import session on the organization's agent. Only the public half of the session key is
   * returned, so this call never handles private key material.
   * @param orgId
   * @param method DID method the key will be imported for
   */
  async createDidImportSession(orgId: string, method: string): Promise<object> {
    try {
      const agentDetails = await this.agentServiceRepository.getOrgAgentDetails(orgId);
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const url = `${agentDetails.agentEndPoint}${CommonConstants.URL_AGENT_DID_IMPORT_SESSION}`;

      return await this.commonService.httpPost(url, { method }, { headers: { authorization: getApiKey } });
    } catch (error) {
      this.logger.error(`error in create did import session : ${stringifyForLog(error)}`);
      throw this.toRpcException(error);
    }
  }

  /**
   * Create did
   * @param payload
   * @returns did and didDocument
   */
  async createDid(createDidPayload: IDidCreate, orgId: string, user: IUserRequestInterface): Promise<object> {
    try {
      const agentDetails = await this.agentServiceRepository.getOrgAgentDetails(orgId);

      if (createDidPayload?.network) {
        const getNameSpace = await this.agentServiceRepository.getLedgerByNameSpace(createDidPayload?.network);
        if (agentDetails.ledgerId !== null) {
          if (agentDetails.ledgerId !== getNameSpace.id) {
            throw new BadRequestException(ResponseMessages.agent.error.networkMismatch);
          }
        }
      }
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const url = this.constructUrl(agentDetails);

      if (createDidPayload.method === DidMethod.POLYGON) {
        createDidPayload.endpoint = agentDetails.agentEndPoint;
      }

      const { isPrimaryDid, ...payload } = createDidPayload;
      const didDetails = await this.getDidDetails(url, payload, getApiKey);
      const getDidByOrg = await this.agentServiceRepository.getOrgDid(orgId);

      await this.checkDidExistence(getDidByOrg, didDetails);

      if (isPrimaryDid) {
        await this.updateAllDidsToNonPrimary(orgId, getDidByOrg);
      }

      const createdDidDetails = {
        orgId,
        did: didDetails?.['did'] ?? didDetails?.['didState']?.['did'],
        didDocument: didDetails?.['didDocument'] ?? didDetails?.['didDoc'] ?? didDetails?.['didState']?.['didDocument'],
        isPrimaryDid,
        orgAgentId: agentDetails.id,
        userId: user.id,
        kmsBackend: this.toKmsBackend(didDetails?.['kmsBackend'])
      };
      const storeDidDetails = await this.storeDid(createdDidDetails);

      if (isPrimaryDid) {
        await this.setPrimaryDidAndLedger(orgId, storeDidDetails, createDidPayload.network, createDidPayload.method);
      }
      if (agentDetails.agentSpinUpStatus === AgentSpinUpStatus.WALLET_CREATED) {
        await this.agentServiceRepository.updateAgentSpinupStatus(orgId);
      }

      return storeDidDetails;
    } catch (error) {
      this.logger.error(`error in create did : ${stringifyForLog(error)}`);
      throw this.toRpcException(error);
    }
  }

  /**
   * Imports a CA issued certificate chain and its leaf private key as a did:x509 into the organization's agent
   * and records the DID for the organization. The private key and passphrase are only forwarded to the agent,
   * they are never logged or stored by the platform.
   */
  async importDidX509(
    importDidX509Payload: IDidX509Import,
    orgId: string,
    user: IUserRequestInterface
  ): Promise<object> {
    try {
      const agentDetails = await this.agentServiceRepository.getOrgAgentDetails(orgId);
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const url = `${agentDetails.agentEndPoint}${CommonConstants.URL_AGENT_IMPORT_DID_X509}`;

      const { isPrimaryDid, ...agentPayload } = importDidX509Payload;
      const imported = await this.commonService
        .httpPost(url, agentPayload, { headers: { authorization: getApiKey } })
        .catch((error) => {
          throw this.isAgentRouteMissing(error)
            ? new NotFoundException(ResponseMessages.agent.error.didX509NotSupported)
            : error;
        });

      if (!imported?.did || !imported?.didDocument) {
        throw new InternalServerErrorException(ResponseMessages.agent.error.importDidX509, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.serverError
        });
      }

      const orgDids = await this.agentServiceRepository.getOrgDid(orgId);
      if (isPrimaryDid) {
        await this.updateAllDidsToNonPrimary(orgId, orgDids);
      }

      // The agent import is idempotent, so is the platform record: importing the same chain again returns it
      const existingDid = orgDids.find((orgDid) => orgDid.did === imported.did);
      const orgDid =
        existingDid ??
        (await this.storeDid({
          orgId,
          did: imported.did,
          didDocument: imported.didDocument,
          isPrimaryDid: Boolean(isPrimaryDid),
          orgAgentId: agentDetails.id,
          userId: user.id,
          kmsBackend: this.toKmsBackend(imported.kmsBackend)
        }));

      if (isPrimaryDid) {
        await this.setPrimaryDidAndLedger(orgId, orgDid, undefined, DidMethod.X509);
      }

      return {
        ...orgDid,
        isPrimaryDid: Boolean(isPrimaryDid) || orgDid.isPrimaryDid,
        keyId: imported.keyId,
        verificationMethodId: imported.verificationMethodId,
        kmsBackend: this.toKmsBackend(imported.kmsBackend)
      };
    } catch (error) {
      this.logger.error(`error in import did:x509 : ${stringifyForLog(error)}`);
      throw this.toRpcException(error);
    }
  }

  /**
   * Returns the certificate chain the organization's agent stores with a did:x509
   */
  async getDidX509Chain(orgId: string, did: string): Promise<object> {
    try {
      const agentDetails = await this.agentServiceRepository.getOrgAgentDetails(orgId);
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const url = `${agentDetails.agentEndPoint}${CommonConstants.URL_AGENT_GET_DID_X509_CHAIN}/${encodeURIComponent(did)}`;

      return await this.commonService.httpGet(url, { headers: { authorization: getApiKey } });
    } catch (error) {
      this.logger.error(`error in get did:x509 chain : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  /**
   * Resolves a DID stored for the organization through the organization's agent. Nothing is written. Only stored
   * DIDs are resolved, so the agent cannot be made to fetch arbitrary identifiers.
   */
  async resolveDid(orgId: string, did: string, source: 'local' | 'network' = 'local'): Promise<object> {
    try {
      const orgDids = await this.agentServiceRepository.getOrgDid(orgId);
      const storedDid = orgDids.find((orgDid) => orgDid.did === did);
      if (!storedDid) {
        throw new NotFoundException(ResponseMessages.organisation.error.didNotFound);
      }

      const agentDetails = await this.agentServiceRepository.getOrgAgentDetails(orgId);
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const resolvePath = CommonConstants.URL_AGENT_RESOLVE_DID.replace('#', encodeURIComponent(did));
      // The agent answers from its own record unless told to resolve over the network
      const query = 'network' === source ? '?useLocalRecord=false' : '';
      const url = `${agentDetails.agentEndPoint}${resolvePath}${query}`;

      const resolved = await this.commonService.httpGet(url, { headers: { authorization: getApiKey } });

      return {
        ...resolved,
        source: 'network' === source ? 'network' : 'local',
        matchesStored: didDocumentsMatch(resolved?.didDocument, storedDid.didDocument)
      };
    } catch (error) {
      this.logger.error(`error in resolve did : ${stringifyForLog(error)}`);
      throw this.toRpcException(error);
    }
  }

  /**
   * Returns the KMS backend of a stored DID as reported by the organization's agent and records it on the DID
   * when it is new or changed. Only stored DIDs are queried. An agent without the route, or one that does not
   * report a backend, yields an unknown backend instead of an error.
   */
  async getDidKms(orgId: string, did: string): Promise<IDidKms> {
    try {
      const orgDids = await this.agentServiceRepository.getOrgDid(orgId);
      const storedDid = orgDids.find((orgDid) => orgDid.did === did);
      if (!storedDid) {
        throw new NotFoundException(ResponseMessages.organisation.error.didNotFound);
      }

      const agentDetails = await this.agentServiceRepository.getOrgAgentDetails(orgId);
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const kmsPath = CommonConstants.URL_AGENT_GET_DID_KMS.replace('#', encodeURIComponent(did));
      const url = `${agentDetails.agentEndPoint}${kmsPath}`;

      let response;
      try {
        response = await this.commonService.httpGet(url, { headers: { authorization: getApiKey } });
      } catch (error) {
        if (this.isAgentRouteMissing(error)) {
          return { did, kmsBackend: null, keys: [] };
        }
        throw error;
      }

      const kmsBackend = this.toKmsBackend(response?.kmsBackend);
      if (!kmsBackend) {
        return { did, kmsBackend: null, keys: [] };
      }

      if (storedDid.kmsBackend !== kmsBackend) {
        await this.agentServiceRepository.updateDidKmsBackend(orgId, did, kmsBackend);
      }

      return { did, kmsBackend, keys: Array.isArray(response?.keys) ? response.keys : [] };
    } catch (error) {
      this.logger.error(`error in get did kms backend : ${stringifyForLog(error)}`);
      throw this.toRpcException(error);
    }
  }

  /**
   * Only the known KMS backends are stored, anything else is treated as unknown
   */
  private toKmsBackend(value: unknown): string | null {
    return 'string' === typeof value && (KMS_BACKENDS as readonly string[]).includes(value) ? value : null;
  }

  /**
   * A 404 that is not a refused connection means the agent has no did:x509 route, i.e. it runs a version
   * without did:x509 support
   */
  private isAgentRouteMissing(error): boolean {
    const status = error?.getStatus?.() ?? error?.response?.statusCode ?? error?.status;
    const reason = JSON.stringify(error?.getResponse?.() ?? error?.response ?? '');
    return HttpStatus.NOT_FOUND === status && !reason.includes(CommonConstants.RESP_ERR_HTTP_ECONNREFUSED);
  }

  /**
   * Converts an error into an RpcException that keeps the upstream status and message. Without this the gateway
   * only sees a generic "Rpc Exception" and reports agent validation failures (an expired import session, a
   * replayed envelope, ...) as 500 "Something went wrong!".
   *
   * Only client errors (4xx) carry the upstream reason. A server error can describe agent or platform internals, so
   * the caller gets a generic message and the details stay in the redacted log line.
   */
  private toRpcException(error): RpcException {
    if (error instanceof RpcException) {
      return error;
    }

    const generic = ResponseMessages.errorMessages.serverError;
    // CommonService reports an unreachable agent as a 404 whose text names the agent's internal address.
    if (this.isConnectionRefused(error)) {
      return new RpcException({ statusCode: HttpStatus.SERVICE_UNAVAILABLE, message: generic, error: generic });
    }

    const status = Number(error?.response?.statusCode ?? error?.response?.status ?? error?.status ?? error?.statusCode);
    const statusCode =
      Number.isInteger(status) && 400 <= status && 600 > status ? status : HttpStatus.INTERNAL_SERVER_ERROR;
    if (HttpStatus.INTERNAL_SERVER_ERROR <= statusCode) {
      return new RpcException({ statusCode, message: generic, error: generic });
    }

    // CommonService wraps an agent response as { statusCode, error: <agent body> }; local exceptions use
    // { statusCode, message, error: '<reason phrase>' }, so only an agent body without a sibling message is a reason.
    const agentError = error?.response?.error;
    const agentMessage = 'object' === typeof agentError && agentError?.message ? agentError.message : undefined;
    const upstreamMessage = 'string' === typeof agentError && !error?.response?.message ? agentError : undefined;
    const message = agentMessage ?? upstreamMessage ?? error?.response?.message ?? error?.message;

    const isText = 'string' === typeof message && 0 < message.length;
    const isTextList =
      Array.isArray(message) && 0 < message.length && message.every((entry) => 'string' === typeof entry);
    const reason = isText || isTextList ? message : generic;
    return new RpcException({ statusCode, message: reason, error: reason });
  }

  private isConnectionRefused(error): boolean {
    const texts = [error?.message, error?.code, error?.response?.message, error?.response?.error];
    return texts.some((text) => 'string' === typeof text && text.includes(CommonConstants.RESP_ERR_HTTP_ECONNREFUSED));
  }

  private constructUrl(agentDetails): string {
    return `${agentDetails.agentEndPoint}${CommonConstants.URL_AGENT_WRITE_DID}`;
  }

  private async getDidDetails(url, payload, apiKey): Promise<object> {
    const didDetails = await this.commonService.httpPost(url, payload, {
      headers: { authorization: apiKey }
    });

    if (!didDetails || Object.keys(didDetails).length === 0) {
      throw new InternalServerErrorException(ResponseMessages.agent.error.createDid, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.serverError
      });
    }

    return didDetails;
  }

  private checkDidExistence(getDidByOrg, didDetails): void {
    const didExist = getDidByOrg.some((orgDidExist) => orgDidExist.did === didDetails.did);
    if (didExist) {
      throw new ConflictException(ResponseMessages.agent.error.didAlreadyExist, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.serverError
      });
    }
  }

  // A single updateMany already clears every DID of the organization. Issuing one per existing DID in
  // parallel made identical statements lock the same rows against each other and deadlock (Postgres 40P01).
  private async updateAllDidsToNonPrimary(orgId, getDidByOrg): Promise<void> {
    if (getDidByOrg?.length) {
      await this.agentServiceRepository.updateIsPrimaryDid(orgId, false);
    }
  }

  private async storeDid(createdDidDetails): Promise<OrgDid> {
    const storeDidDetails = await this.agentServiceRepository.storeDidDetails(createdDidDetails);

    if (!storeDidDetails) {
      throw new InternalServerErrorException(ResponseMessages.agent.error.storeDid, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.serverError
      });
    }

    return storeDidDetails;
  }

  private async setPrimaryDidAndLedger(orgId, storeDidDetails, network, method): Promise<void> {
    if (storeDidDetails.did && storeDidDetails.didDocument) {
      await this.agentServiceRepository.setPrimaryDid(storeDidDetails.did, orgId, storeDidDetails.didDocument);
    }

    if (network) {
      const getLedgerDetails = await this.agentServiceRepository.getLedgerByNameSpace(network);
      await this.agentServiceRepository.updateLedgerId(orgId, getLedgerDetails.id);
    } else {
      const noLedgerData = await this.agentServiceRepository.getLedger(Ledgers.Not_Applicable);
      if (!noLedgerData) {
        throw new NotFoundException(ResponseMessages.agent.error.noLedgerFound);
      }
      await this.agentServiceRepository.updateLedgerId(orgId, noLedgerData?.id);
    }
  }

  /**
   * @returns Secp256k1 key pair for polygon DID
   */
  async createSecp256k1KeyPair(orgId: string): Promise<object> {
    try {
      const platformAdminSpinnedUp = await this.agentServiceRepository.platformAdminAgent(
        CommonConstants.PLATFORM_ADMIN_ORG
      );

      const getPlatformAgentEndPoint = platformAdminSpinnedUp.org_agents[0].agentEndPoint;
      const getDcryptedToken = await this.commonService.decryptPassword(platformAdminSpinnedUp?.org_agents[0].apiKey);

      const url = `${getPlatformAgentEndPoint}${CommonConstants.CREATE_POLYGON_SECP256k1_KEY}`;
      this.logger.log(`Creating Secp256k1 key pair at URL: ${url}`);
      const createKeyPairResponse = await this.commonService.httpPost(
        url,
        {},
        { headers: { authorization: getDcryptedToken } }
      );
      return createKeyPairResponse;
    } catch (error) {
      this.logger.error(`error in createSecp256k1KeyPair : ${stringifyForLog(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  private async getPlatformAdminAndNotify(clientSocketId: string | undefined): Promise<IOrgAgentsResponse> {
    const socket = await this.createSocketInstance();
    if (clientSocketId) {
      socket.emit('agent-spinup-process-initiated', { clientId: clientSocketId });
    }

    const platformAdminSpinnedUp = await this.agentServiceRepository.platformAdminAgent(
      CommonConstants.PLATFORM_ADMIN_ORG
    );

    if (!platformAdminSpinnedUp) {
      this.logger.error(`Agent not able to spin-up`);
      throw new BadRequestException(ResponseMessages.agent.error.notAbleToSpinp, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.serverError
      });
    }

    return platformAdminSpinnedUp;
  }

  /**
   * Create tenant on the agent
   * @param payload
   * @param ledgerIds
   * @param platformAdminSpinnedUp
   * @returns Get tanant status
   */

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async createTenantAndNotify(payload: ITenantDto, platformAdminSpinnedUp: IOrgAgentsResponse): Promise<any> {
    const WalletSetupPayload = { ...payload };
    const socket = await this.createSocketInstance();
    if (WalletSetupPayload.clientSocketId) {
      socket.emit('agent-spinup-process-initiated', { clientId: WalletSetupPayload.clientSocketId });
    }
    const walletLabel = WalletSetupPayload.label;

    delete WalletSetupPayload.label;
    delete WalletSetupPayload.clientSocketId;
    delete WalletSetupPayload.orgId;
    delete WalletSetupPayload.ledgerId;

    const getDcryptedToken = await this.getPlatformAdminApiKey(platformAdminSpinnedUp);
    const walletResponseDetails = await this._createTenantWallet(
      walletLabel,
      platformAdminSpinnedUp.org_agents[0].agentEndPoint,
      getDcryptedToken
    );
    if (!walletResponseDetails || !walletResponseDetails.id || !walletResponseDetails.token) {
      throw new InternalServerErrorException('Error while creating the wallet');
    }
    return {
      walletResponseDetails
    };
  }
  //

  /**
   * Create tenant wallet on the agent
   * @param createTenantWalletPayload
   * @returns Get tanant status
   */

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async _createTenantWallet(label, endpoint, agentApiKey): Promise<any> {
    //remove any

    const createTenantOptions = {
      config: { label }
    };
    // Invoke an API request from the agent to create multi-tenant agent
    const tenantDetails = await this.commonService.httpPost(
      `${endpoint}${CommonConstants.URL_SHAGENT_CREATE_TENANT}`,
      createTenantOptions,
      { headers: { authorization: agentApiKey } }
    );
    return tenantDetails;
  }

  private async handleCreateDid(
    agentEndpoint: string,
    didPayload: Record<string, string>,
    apiKey: string
  ): Promise<ICreateTenant> {
    try {
      return await this.commonService.httpPost(`${agentEndpoint}${CommonConstants.URL_AGENT_WRITE_DID}`, didPayload, {
        headers: { authorization: apiKey }
      });
    } catch (error) {
      this.logger.error('Error creating did:', error.message || error);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  /**
   * Create tenant wallet on the agent
   * @param _createDID
   * @returns Get tanant status
   */
  private async _createDID(didCreateOption): Promise<ICreateTenant> {
    const { didPayload, agentEndpoint, apiKey } = didCreateOption;
    // Invoke an API request from the agent to create multi-tenant agent

    //To Do : this is a temporary fix in normal case the api should return correct data in first attempt , to be removed in future on fixing did/write api response
    const retryOptions = {
      retries: 2
    };

    const didDetails = await retry(async () => {
      const data = await this.handleCreateDid(agentEndpoint, didPayload, apiKey);
      if (data?.didDocument || data?.didDoc) {
        return data;
      }

      throw new Error('Invalid response, retrying...');
    }, retryOptions);

    return didDetails;
  }

  private async createSocketInstance(): Promise<Socket> {
    return io(`${process.env.SOCKET_HOST}`, {
      reconnection: true,
      reconnectionDelay: 5000,
      reconnectionAttempts: Infinity,
      autoConnect: true,
      transports: ['websocket']
    });
  }

  private async notifyClientSocket(eventName: string, clientId: string | undefined): Promise<void> {
    const socket = await this.createSocketInstance();
    if (clientId) {
      socket.emit(eventName, { clientId });
    }
  }

  private async handleError(error: Error, clientSocketId: string | undefined): Promise<void> {
    this.logger.error(`Error in creating tenant: ${error}`);
    const socket = await this.createSocketInstance();

    if (clientSocketId) {
      socket.emit('error-in-wallet-creation-process', { clientId: clientSocketId, error });
    }
  }

  async createSchema(payload: ITenantSchema): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(payload.orgId);
      let schemaResponse;

      if (OrgAgentType.DEDICATED === payload.agentType) {
        const url = `${payload.agentEndPoint}${CommonConstants.URL_SCHM_CREATE_SCHEMA}`;
        const schemaPayload = {
          attributes: payload.attributes,
          version: payload.version,
          name: payload.name,
          issuerId: payload.issuerId
        };
        schemaResponse = await this.commonService
          .httpPost(url, schemaPayload, { headers: { authorization: getApiKey } })
          .then(async (schema) => schema)
          .catch((error) => {
            throw new InternalServerErrorException(ResponseMessages.agent.error.agentDown, {
              cause: new Error(),
              description: ResponseMessages.errorMessages.serverError
            });
          });
      } else if (OrgAgentType.SHARED === payload.agentType) {
        const url = `${payload.agentEndPoint}${CommonConstants.URL_SCHM_CREATE_SCHEMA}`.replace(
          '#',
          `${payload.tenantId}`
        );
        const schemaPayload = {
          attributes: payload.payload.attributes,
          version: payload.payload.version,
          name: payload.payload.name,
          issuerId: payload.payload.issuerId
        };
        schemaResponse = await this.commonService
          .httpPost(url, schemaPayload, { headers: { authorization: getApiKey } })
          .then(async (schema) => schema)
          .catch((error) => {
            throw new InternalServerErrorException(ResponseMessages.agent.error.agentDown, {
              cause: new Error(),
              description: ResponseMessages.errorMessages.serverError
            });
          });
      }
      return schemaResponse;
    } catch (error) {
      this.logger.error(`Error in creating schema: ${error}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async getSchemaById(payload: GetSchemaAgentRedirection): Promise<object> {
    try {
      let schemaResponse;

      const getApiKey = await this.getOrgAgentApiKey(payload.orgId);
      if (OrgAgentType.DEDICATED === payload.agentType) {
        const url = `${payload.agentEndPoint}${CommonConstants.URL_SCHM_GET_SCHEMA_BY_ID.replace(
          '#',
          `${payload.schemaId}`
        )}`;
        schemaResponse = await this.commonService
          .httpGet(url, { headers: { authorization: getApiKey } })
          .then(async (schema) => schema);
      } else if (OrgAgentType.SHARED === payload.agentType) {
        const url = `${payload.agentEndPoint}${CommonConstants.URL_SCHM_GET_SCHEMA_BY_ID}`.replace(
          '#',
          `${payload.payload.schemaId}`
        );

        schemaResponse = await this.commonService
          .httpGet(url, { headers: { authorization: getApiKey } })
          .then(async (schema) => schema);
      }
      return schemaResponse;
    } catch (error) {
      this.logger.error(`Error in getting schema: ${error}`);
      throw error;
    }
  }

  async createCredentialDefinition(payload: ITenantCredDef): Promise<object> {
    try {
      let credDefResponse;

      const getApiKey = await this.getOrgAgentApiKey(payload.orgId);
      if (OrgAgentType.DEDICATED === String(payload.agentType)) {
        const url = `${payload.agentEndPoint}${CommonConstants.URL_SCHM_CREATE_CRED_DEF}`;
        const credDefPayload = {
          tag: payload.tag,
          schemaId: payload.schemaId,
          issuerId: payload.issuerId
        };

        credDefResponse = await this.commonService
          .httpPost(url, credDefPayload, { headers: { authorization: getApiKey } })
          .then(async (credDef) => credDef);
      } else if (OrgAgentType.SHARED === payload.agentType) {
        const url = `${payload.agentEndPoint}${CommonConstants.URL_SCHM_CREATE_CRED_DEF}`;
        const credDefPayload = {
          tag: payload.payload.tag,
          schemaId: payload.payload.schemaId,
          issuerId: payload.payload.issuerId
        };
        credDefResponse = await this.commonService
          .httpPost(url, credDefPayload, { headers: { authorization: getApiKey } })
          .then(async (credDef) => credDef);
      }

      return credDefResponse;
    } catch (error) {
      this.logger.error(`Error in creating credential definition: ${error}`);
      throw error;
    }
  }

  async getCredentialDefinitionById(payload: IGetCredDefAgentRedirection): Promise<object> {
    try {
      let credDefResponse;

      const getApiKey = await this.getOrgAgentApiKey(payload.orgId);
      if (OrgAgentType.DEDICATED === payload.agentType) {
        const url = `${payload.agentEndPoint}${CommonConstants.URL_SCHM_GET_CRED_DEF_BY_ID.replace(
          '#',
          `${payload.credentialDefinitionId}`
        )}`;
        credDefResponse = await this.commonService
          .httpGet(url, { headers: { authorization: getApiKey } })
          .then(async (credDef) => credDef);
      } else if (OrgAgentType.SHARED === payload.agentType) {
        const url = `${payload.agentEndPoint}${CommonConstants.URL_SCHM_GET_CRED_DEF_BY_ID}`.replace(
          '#',
          `${payload.payload.credentialDefinitionId}`
        );
        credDefResponse = await this.commonService
          .httpGet(url, { headers: { authorization: getApiKey } })
          .then(async (credDef) => credDef);
      }
      return credDefResponse;
    } catch (error) {
      this.logger.error(`Error in getting schema: ${error}`);
      throw error;
    }
  }

  async createLegacyConnectionInvitation(
    connectionPayload: IConnectionDetails,
    url: string,
    orgId: string
  ): Promise<InvitationMessage> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpPost(url, connectionPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);

      return data;
    } catch (error) {
      this.logger.error(`Error in connection Invitation in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async sendCredentialCreateOffer(issueData: IIssuanceCreateOffer, url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpPost(url, issueData, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in sendCredentialCreateOffer in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }
  async getProofPresentations(url: string, apiKey: string): Promise<object> {
    try {
      const getProofPresentationsData = await this.commonService
        .httpGet(url, { headers: { authorization: apiKey } })
        .then(async (response) => response);

      return getProofPresentationsData;
    } catch (error) {
      this.logger.error(`Error in proof presentations in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async oidcIssuerCreate(issueData, url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpPost(url, issueData, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in oidcIssuerCreate in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async deleteOidcIssuer(url: string, orgId: string): Promise<object | string> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const response = await this.commonService.httpDelete(url, {
        headers: { authorization: getApiKey }
      });
      if (response?.status === 204 || response?.status === 200) {
        return response.data.message || 'Data deleted successfully';
      }
    } catch (error) {
      this.logger.error(`Error in deleteOidcIssuer in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async oidcGetIssuerById(url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpGet(url, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in oidcGetIssuerById in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async oidcGetIssuers(url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpGet(url, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in oidcGetIssuers in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async oidcCreateCredentialOffer(credentialPayload, url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpPost(url, credentialPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in oidcCreateCredentialOffer in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async oidcUpdateCredentialOffer(issuanceMetadata, url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpPut(url, issuanceMetadata, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in _oidcUpdateCredentialOffer in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async oidcGetCredentialOfferById(url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpGet(url, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in _oidcGetCredentialOfferById in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async oidcGetAllCredentialOffers(url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpGet(url, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in _oidcGetAllCredentialOffers in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async oidcDeleteCredentialOffer(url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpDelete(`${url}`, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in _oidcDeleteCredentialOffer in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  /**
   * Without `entries` the agent revokes every credential of the session; with them only those. An empty
   * `entries` list is rejected, never sent as a revoke of the whole session.
   */
  async oidcRevokeCredential(
    url: string,
    orgId: string,
    entries?: { listId: string; index: number }[]
  ): Promise<object> {
    try {
      if (entries !== undefined && null !== entries && (!Array.isArray(entries) || 0 === entries.length)) {
        throw new BadRequestException('entries must be a non-empty array; leave it out to revoke the whole session.');
      }
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const body = entries?.length ? { entries: entries.map(({ listId, index }) => ({ listId, index })) } : {};
      const data = await this.commonService
        .httpPost(`${url}`, body, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      const errorMsg = error.response ? JSON.stringify(error.response.data) : error.message;
      this.logger.error(`Error in oidcRevokeCredential in agent service : ${errorMsg}`);
      throw error;
    }
  }

  async didcommRevokeCredential(
    url: string,
    orgId: string,
    listId: string,
    index: number,
    issuerDid: string
  ): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpPost(url, { listId, index, issuerDid }, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      const errorMsg = error.response ? JSON.stringify(error.response.data) : error.message;
      this.logger.error(`Error in didcommRevokeCredential in agent service : ${errorMsg}`);
      throw error;
    }
  }

  async oidcIssuerTemplate(templatePayload, url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpPut(url, templatePayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in oidcIssuerTemplate in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async getIssueCredentials(url: string, apiKey: string): Promise<object> {
    try {
      const data = await this.commonService
        .httpGet(url, { headers: { authorization: apiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in getIssueCredentials in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async getProofPresentationById(url: string, orgId: string): Promise<object> {
    try {
      const getProofPresentationById = await this.agentCall(url, orgId);
      return getProofPresentationById;
    } catch (error) {
      this.logger.error(`Error in proof presentation by id in agent service : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async getIssueCredentialsbyCredentialRecordId(url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpGet(url, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in getIssueCredentialsbyCredentialRecordId in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async sendProofRequest(
    proofRequestPayload: ISendProofRequestPayload,
    url: string,
    orgId: string
  ): Promise<IAgentProofRequest> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const sendProofRequest = await this.commonService
        .httpPost(url, proofRequestPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return sendProofRequest;
    } catch (error) {
      this.logger.error(`Error in send proof request in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async verifyPresentation(url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const verifyPresentation = await this.commonService
        .httpPost(url, '', { headers: { authorization: getApiKey } })
        .then(async (response) => response)
        .catch((error) => this.handleAgentSpinupStatusErrors(error));
      return verifyPresentation;
    } catch (error) {
      this.logger.error(`Error in verify proof presentation in agent service : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async getConnections(url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const data = await this.commonService
        .httpGet(url, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return data;
    } catch (error) {
      this.logger.error(`Error in getConnections in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async getConnectionsByconnectionId(url: string, orgId: string): Promise<object> {
    try {
      const getConnectionsByconnectionId = await this.agentCall(url, orgId);
      return getConnectionsByconnectionId;
    } catch (error) {
      this.logger.error(`Error in getConnectionsByconnectionId in agent service : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  /**
   * Get agent health
   * @param orgId
   * @returns agent status
   */
  async getAgentHealthDetails(orgId: string): Promise<IAgentStatus> {
    try {
      // Get organization agent details
      const orgAgentDetails: org_agents = await this.agentServiceRepository.getOrgAgentDetails(orgId);
      let agentApiKey;
      if (orgAgentDetails) {
        agentApiKey = await this.getOrgAgentApiKey(orgId);
      }

      if (!orgAgentDetails) {
        throw new NotFoundException(ResponseMessages.agent.error.agentNotExists, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }

      if (!orgAgentDetails?.agentEndPoint) {
        throw new NotFoundException(ResponseMessages.agent.error.agentUrl, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }

      // Invoke an API request from the agent to assess its current status
      const agentHealthData = await this.commonService
        .httpGet(`${orgAgentDetails.agentEndPoint}${CommonConstants.URL_AGENT_STATUS}`, {
          headers: { authorization: agentApiKey }
        })
        .then(async (response) => response);

      return agentHealthData;
    } catch (error) {
      this.logger.error(`Agent health details : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  /**
   * Get agent health
   * @param orgId
   * @returns agent status
   */
  async signDataFromAgent(data: SignDataDto, orgId: string): Promise<IAgentStatus> {
    try {
      // Get organization agent details
      const orgAgentDetails: org_agents = await this.agentServiceRepository.getOrgAgentDetails(orgId);
      let agentApiKey;
      if (orgAgentDetails) {
        agentApiKey = await this.getOrgAgentApiKey(orgId);
      }

      if (!orgAgentDetails) {
        throw new NotFoundException(ResponseMessages.agent.error.agentNotExists, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }

      if (!orgAgentDetails?.agentEndPoint) {
        throw new NotFoundException(ResponseMessages.agent.error.agentUrl, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }
      const url = getAgentUrl(orgAgentDetails.agentEndPoint, CommonConstants.SIGN_DATA_FROM_AGENT);

      const { dataTypeToSign, credentialPayload, rawPayload, sdJwtPayload, storeCredential } = data;

      if (dataTypeToSign === 'jsonLd' && credentialPayload) {
        // Currently, get only primary did for issuance
        const diddoc = await this.agentServiceRepository.getOrgDid(orgId, true);
        const verificationMethod = diddoc[0].didDocument['verificationMethod'] as IVerificationMethod[];
        // For now, we are strictly restricting dids and verification method associated with the primary did
        // We can optionally modify it to be taken from the payload itself
        credentialPayload.verificationMethod = verificationMethod[0].id;
      }

      let dataToSign: object = dataTypeToSign === 'jsonLd' ? credentialPayload : rawPayload;
      if ('sdJwt' === dataTypeToSign) {
        const { issuerDid, ...sdJwtVc } = sdJwtPayload;
        dataToSign = { ...sdJwtVc, verificationMethod: await this.getSigningVerificationMethod(orgId, issuerDid) };
      }

      // Invoke an API request from the agent to assess its current status
      const signedDataFromAgent = await this.commonService
        .httpPost(
          // The agent does not keep SD-JWT VCs it signs this way
          `${url}?dataTypeToSign=${dataTypeToSign}&storeCredential=${'sdJwt' === dataTypeToSign ? false : storeCredential}`,
          { ...dataToSign },
          {
            headers: { authorization: agentApiKey }
          }
        )
        .then(async (response) => response);

      return signedDataFromAgent;
    } catch (error) {
      this.logger.error(`Agent signature request details : ${JSON.stringify(error)}`);
      const response = error.response ?? error;
      // The gateway only returns `message`, which would be "Request failed with status code 400" without the reason
      const reason = HttpStatus.BAD_REQUEST === response.statusCode && response.error?.message;
      throw new RpcException(reason ? { ...response, message: reason } : response);
    }
  }

  /** The key of one of the organisation's own DIDs: the requested one, or else its primary DID. */
  private async getSigningVerificationMethod(orgId: string, issuerDid?: string): Promise<string> {
    const orgDids = await this.agentServiceRepository.getOrgDid(orgId, !issuerDid);
    const orgDid = orgDids.find(({ did, isArchived }) => !isArchived && (!issuerDid || did === issuerDid));
    const verificationMethod = orgDid?.didDocument?.['verificationMethod'] as IVerificationMethod[] | undefined;
    if (!verificationMethod?.[0]?.id) {
      throw new NotFoundException(ResponseMessages.agent.error.signingDidNotFound, {
        cause: new Error(ResponseMessages.agent.error.signingDidNotFound),
        description: ResponseMessages.errorMessages.notFound
      });
    }
    return verificationMethod[0].id;
  }

  /**
   * Get agent health
   * @param orgId
   * @returns agent status
   */
  async verifysignature(data: unknown, orgId: string): Promise<IAgentStatus> {
    try {
      // Get organization agent details
      const orgAgentDetails: org_agents = await this.agentServiceRepository.getOrgAgentDetails(orgId);
      let agentApiKey;
      if (orgAgentDetails) {
        agentApiKey = await this.getOrgAgentApiKey(orgId);
      }

      if (!orgAgentDetails) {
        throw new NotFoundException(ResponseMessages.agent.error.agentNotExists, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }

      if (!orgAgentDetails?.agentEndPoint) {
        throw new NotFoundException(ResponseMessages.agent.error.agentUrl, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }
      const url = getAgentUrl(orgAgentDetails.agentEndPoint, CommonConstants.VERIFY_SIGNED_DATA_FROM_AGENT);

      // Invoke an API request from the agent to assess its current status
      const signedDataFromAgent = await this.commonService
        .httpPost(`${url}`, data, {
          headers: { authorization: agentApiKey }
        })
        .then(async (response) => response);

      return signedDataFromAgent;
    } catch (error) {
      this.logger.error(`Agent signature request details : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ?? error);
    }
  }

  async getLedgerConfigDetails(user: IUserRequestInterface): Promise<object> {
    try {
      const getLedgerConfigData = await this.agentServiceRepository.getLedgerConfigByOrgId();
      return getLedgerConfigData;
    } catch (error) {
      this.logger.error(`Error in send out of band proof request in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async sendOutOfBandProofRequest(
    proofRequestPayload: ISendProofRequestPayload,
    url: string,
    orgId: string
  ): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const sendProofRequest = await this.commonService
        .httpPost(url, proofRequestPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return sendProofRequest;
    } catch (error) {
      this.logger.error(`Error in send out of band proof request in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async getVerifiedProofDetails(url: string, orgId: string): Promise<object> {
    try {
      const getVerifiedProofDetails = await this.agentCall(url, orgId);
      return getVerifiedProofDetails;
    } catch (error) {
      this.logger.error(`Error in get verified proof details in agent service : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async schemaEndorsementRequest(url: string, orgId: string, requestSchemaPayload: object): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const schemaRequest = await this.commonService
        .httpPost(url, requestSchemaPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return schemaRequest;
    } catch (error) {
      this.logger.error(`Error in schema endorsement request in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async credDefEndorsementRequest(url: string, orgId: string, requestSchemaPayload: object): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const credDefRequest = await this.commonService
        .httpPost(url, requestSchemaPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return credDefRequest;
    } catch (error) {
      this.logger.error(
        `Error in credential-definition endorsement request in agent service : ${JSON.stringify(error)}`
      );
      throw error;
    }
  }

  async signTransaction(url: string, orgId: string, signEndorsementPayload: object): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const signEndorsementTransaction = await this.commonService
        .httpPost(url, signEndorsementPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);

      return signEndorsementTransaction;
    } catch (error) {
      this.logger.error(`Error in sign transaction in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async sumbitTransaction(url: string, orgId: string, submitEndorsementPayload: object): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const signEndorsementTransaction = await this.commonService
        .httpPost(url, submitEndorsementPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);

      return signEndorsementTransaction;
    } catch (error) {
      this.logger.error(`Error in sumbit transaction in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async outOfBandCredentialOffer(
    outOfBandIssuancePayload: IOutOfBandCredentialOffer,
    url: string,
    orgId: string
  ): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const sendOutOfbandCredentialOffer = await this.commonService
        .httpPost(url, outOfBandIssuancePayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return sendOutOfbandCredentialOffer;
    } catch (error) {
      this.logger.error(`Error in out-of-band credential in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  private async getDeleteWalletApiKey(agentType: string, orgApiKey: string): Promise<string> {
    if (agentType !== OrgAgentType.SHARED) {
      return orgApiKey;
    }
    const platformAdminSpinnedUp = await this.agentServiceRepository.platformAdminAgent(
      CommonConstants.PLATFORM_ADMIN_ORG
    );
    return this.commonService.decryptPassword(platformAdminSpinnedUp?.org_agents[0].apiKey);
  }

  async deleteWallet(orgId: string, user: user): Promise<object> {
    try {
      // Retrieve the API key and agent information
      const [getApiKeyResult, orgAgentResult] = await Promise.allSettled([
        this.getOrgAgentApiKey(orgId),
        this.agentServiceRepository.getAgentApiKey(orgId)
      ]);

      if (orgAgentResult.status === PromiseResult.FULFILLED && !orgAgentResult.value) {
        throw new NotFoundException(ResponseMessages.agent.error.walletDoesNotExists);
      }

      if (getApiKeyResult.status === PromiseResult.REJECTED) {
        throw new InternalServerErrorException(`Failed to get API key: ${getApiKeyResult.reason}`);
      }

      if (orgAgentResult.status === PromiseResult.REJECTED) {
        throw new InternalServerErrorException(`Failed to get agent information: ${orgAgentResult.reason}`);
      }

      const orgAgent = orgAgentResult?.value;

      const orgAgentTypeResult = await this.agentServiceRepository.getOrgAgentType(orgAgent.orgAgentTypeId);

      if (!orgAgentTypeResult) {
        throw new NotFoundException(ResponseMessages.agent.error.orgAgentNotFound);
      }

      const getApiKey = await this.getDeleteWalletApiKey(orgAgentTypeResult.agent, getApiKeyResult?.value);

      // Determine the URL based on the agent type
      const url =
        orgAgentTypeResult.agent === OrgAgentType.SHARED
          ? `${orgAgent.agentEndPoint}${CommonConstants.URL_SHAGENT_DELETE_SUB_WALLET}`.replace('#', orgAgent?.tenantId)
          : `${orgAgent.agentEndPoint}${CommonConstants.URL_DELETE_WALLET}`;

      // Refuse early if the org still has connections, credentials or presentations
      await this.agentServiceRepository.assertOrgAgentNotReferenced(orgId);

      // Remove the wallet on the agent first, so a failure here leaves the database untouched and retryable
      const deleteWallet = await this.commonService.httpDelete(url, {
        headers: { authorization: getApiKey }
      });

      if (deleteWallet.status !== HttpStatus.NO_CONTENT) {
        throw new InternalServerErrorException(ResponseMessages.agent.error.walletNotDeleted);
      }

      // Delete org agent and related records
      const { orgDid, agentInvitation, deleteOrgAgent } = await this.agentServiceRepository.deleteOrgAgentByOrg(orgId);

      const deletions = [
        { records: orgDid.count, tableName: 'org_dids' },
        { records: agentInvitation.count, tableName: 'agent_invitations' },
        { records: deleteOrgAgent ? 1 : 0, tableName: 'org_agents' }
      ];

      // Archive schemas only when the org had a DID (a freshly created wallet has none)
      const did = orgAgent?.orgDid;
      if (did) {
        await this._updateIsSchemaArchivedFlag(did);
      }

      await Promise.all(
        deletions
          .filter(({ records }) => records)
          .map(({ records, tableName }) =>
            this.userActivityRepository._orgDeletedActivity(
              orgId,
              user,
              { deletedRecordsCount: records, deletedRecordInTable: tableName },
              RecordType.WALLET
            )
          )
      );

      return deleteOrgAgent;
    } catch (error) {
      this.logger.error(`Error in delete wallet in agent service: ${JSON.stringify(error.message)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async _updateIsSchemaArchivedFlag(did: string): Promise<{
    count: number;
  }> {
    const pattern = { cmd: 'archive-schemas' };

    const payload = {
      did
    };
    const updatedSchemaInfo = await this.agentServiceProxy
      .send(pattern, payload)
      .toPromise()
      .catch((error) => {
        this.logger.error(`catch: ${JSON.stringify(error)}`);
        throw new HttpException(
          {
            status: error.status,
            error: error.message
          },
          error.status
        );
      });
    return updatedSchemaInfo;
  }

  async receiveInvitationUrl(receiveInvitationUrl: IReceiveInvitationUrl, url: string, orgId: string): Promise<string> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const receiveInvitationUrlRes = await this.commonService
        .httpPost(url, receiveInvitationUrl, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return receiveInvitationUrlRes;
    } catch (error) {
      this.logger.error(`Error in receive invitation in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async receiveInvitation(receiveInvitation: IReceiveInvitation, url: string, orgId: string): Promise<string> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const receiveInvitationRes = await this.commonService
        .httpPost(url, receiveInvitation, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return receiveInvitationRes;
    } catch (error) {
      this.logger.error(`Error in receive invitation in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async getOrgAgentApiKey(orgId: string): Promise<string> {
    try {
      const orgAgentDetails = await this.agentServiceRepository.getAgentApiKey(orgId);
      const orgAgentId = await this.agentServiceRepository.getOrgAgentTypeDetails(OrgAgentType.SHARED);
      let agentApiKey;
      if (
        orgAgentDetails?.orgAgentTypeId === orgAgentId &&
        (orgAgentDetails.apiKey === '' || orgAgentDetails.apiKey === null)
      ) {
        const platformAdminSpinnedUp = await this.agentServiceRepository.platformAdminAgent(
          CommonConstants.PLATFORM_ADMIN_ORG
        );
        if (!platformAdminSpinnedUp) {
          throw new InternalServerErrorException(ResponseMessages.agent.error.notConfigured);
        }
        const walletDetails: WalletDetails = {
          agentEndPoint: platformAdminSpinnedUp.org_agents[0]?.agentEndPoint,
          apiKey: await this.commonService.decryptPassword(platformAdminSpinnedUp.org_agents[0]?.apiKey),
          tenantId: orgAgentDetails.tenantId,
          orgId: orgAgentDetails.orgId
        };
        const { apiKey } = await this.getTenantToken(walletDetails);
        if (!apiKey) {
          throw new NotFoundException(ResponseMessages.agent.error.tenantWalletToken, {
            cause: new Error(),
            description: ResponseMessages.errorMessages.notFound
          });
        }
        agentApiKey = apiKey;
      } else {
        if (!orgAgentDetails?.apiKey) {
          throw new NotFoundException(ResponseMessages.agent.error.apiKeyNotExist);
        }
        agentApiKey = orgAgentDetails?.apiKey;
      }
      const decryptedToken = await this.commonService.decryptPassword(agentApiKey);
      return decryptedToken;
    } catch (error) {
      this.logger.error(`Agent api key details : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async getTenantToken(walletDetails: WalletDetails): Promise<org_agents> {
    try {
      const { agentEndPoint, apiKey, tenantId, orgId } = walletDetails;
      if (!agentEndPoint || !apiKey || !tenantId || !orgId) {
        throw new BadRequestException(ResponseMessages.agent.error.invalidTenantDetails, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.badRequest
        });
      }
      const tenantWalletToken = await this.commonService.getTenantWalletToken(agentEndPoint, apiKey, tenantId);
      if (!tenantWalletToken) {
        throw new NotFoundException(ResponseMessages.agent.error.tenantWalletToken, {
          cause: new Error(),
          description: ResponseMessages.errorMessages.notFound
        });
      }
      const EncryptedTenantToken = await this.tokenEncryption(tenantWalletToken);
      const updatedTenantDetails = await this.agentServiceRepository.updateTenantToken(orgId, EncryptedTenantToken);
      return updatedTenantDetails;
    } catch (error) {
      this.logger.error(`Error in getting org agent type : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async handleAgentSpinupStatusErrors(error: string): Promise<object> {
    if (error && Object.keys(error).length === 0) {
      throw new InternalServerErrorException(ResponseMessages.agent.error.agentDown, {
        cause: new Error(),
        description: ResponseMessages.errorMessages.serverError
      });
    } else {
      throw error;
    }
  }

  async sendQuestion(questionPayload: IQuestionPayload, url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const sendQuestionRes = await this.commonService
        .httpPost(url, questionPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return sendQuestionRes;
    } catch (error) {
      this.logger.error(`Error in send question in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async sendBasicMessage(messagePayload: IBasicMessage, url: string, orgId: string): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const basicMessageRes = await this.commonService
        .httpPost(url, messagePayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return basicMessageRes;
    } catch (error) {
      this.logger.error(`Error in sendBasicMessage in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async getQuestionAnswersRecord(url: string, orgId: string): Promise<object> {
    try {
      const getQuestionAnswersRecord = await this.agentCall(url, orgId);
      return getQuestionAnswersRecord;
    } catch (error) {
      this.logger.error(`Error in getQuestionAnswersRecord in agent service : ${JSON.stringify(error)}`);
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async agentCall(url: string, orgId: string): Promise<object> {
    const getApiKey = await this.getOrgAgentApiKey(orgId);

    const data = await this.commonService
      .httpGet(url, { headers: { authorization: getApiKey } })
      .then(async (response) => response)
      .catch((error) => this.handleAgentSpinupStatusErrors(error));

    return data;
  }

  async createW3CSchema(url: string, orgId: string, schemaRequestPayload): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const schemaRequest = await this.commonService
        .httpPost(url, schemaRequestPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return schemaRequest;
    } catch (error) {
      this.logger.error(`Error in createW3CSchema request in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async createConnectionInvitation(
    url: string,
    orgId: string,
    connectionPayload: ICreateConnectionInvitation
  ): Promise<object> {
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const createConnectionInvitation = await this.commonService
        .httpPost(url, connectionPayload, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return createConnectionInvitation;
    } catch (error) {
      this.logger.error(`Error in create connection invitation in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  private async tokenEncryption(token: string): Promise<string> {
    try {
      const secret = process.env.CRYPTO_PRIVATE_KEY;
      if (!secret) {
        this.logger.error('CRYPTO_PRIVATE_KEY is not configured');
        throw new InternalServerErrorException('Encryption key is not configured');
      }
      const encryptedToken = encryptSecret(JSON.stringify(token), secret);

      return encryptedToken;
    } catch (error) {
      throw error;
    }
  }

  async createX509Certificate(options: X509CreateCertificateOptions, url: string, orgId: string): Promise<object> {
    try {
      this.logger.log('Start creating X509 certificate');
      this.logger.debug('Creating X509 certificate with options', options);
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const x509Certificate = await this.commonService
        .httpPost(url, options, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return x509Certificate;
    } catch (error) {
      this.logger.error(`Error in creating x509 certificate in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async decodeX509Certificate(options: x509CertificateDecodeDto, url: string, orgId: string): Promise<object> {
    try {
      this.logger.log('Start decoding X509 certificate');
      this.logger.debug('Decoding X509 certificate with options', options);
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const x509Certificate = await this.commonService
        .httpPost(url, options, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return x509Certificate;
    } catch (error) {
      this.logger.error(`Error in decoding x509 certificate in agent service : ${JSON.stringify(error)}`);
      throw error;
    }
  }

  async importX509Certificate(options: IX509ImportCertificateOptionsDto, url: string, orgId: string): Promise<object> {
    try {
      this.logger.log('Start importing X509 certificate');
      this.logger.debug(`Importing X509 certificate with options`, options.certificate);
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const x509Certificate = await this.commonService
        .httpPost(url, options, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return x509Certificate;
    } catch (error) {
      this.logger.error(`Error in creating x509 certificate in agent service : ${stringifyForLog(error)}`);
      throw error;
    }
  }

  async createOid4vpVerifier(verifierDetails: CreateVerifier, url: string, orgId: string): Promise<object> {
    this.logger.log(`[createOid4vpVerifier] Creating OID4VP verifier for orgId=${orgId || 'N/A'}`);
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const createVerifier = await this.commonService
        .httpPost(url, verifierDetails, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return createVerifier;
    } catch (error) {
      this.logger.error(
        `[createOid4vpVerifier] Error in creating oid4vp verifier in agent service : ${JSON.stringify(error)}`
      );
      throw error;
    }
  }

  async deleteOid4vpVerifier(url: string, orgId: string): Promise<object> {
    this.logger.log(`[deleteOid4vpVerifier] Deleting OID4VP verifier for orgId=${orgId || 'N/A'}`);
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const deleteVerifier = await this.commonService.httpDelete(url, { headers: { authorization: getApiKey } });
      return deleteVerifier.data ?? deleteVerifier;
    } catch (error) {
      this.logger.error(
        `[deleteOid4vpVerifier] Error in deleting oid4vp verifier in agent service : ${JSON.stringify(error)}`
      );
      throw error;
    }
  }

  async updateOid4vpVerifier(verifierDetails: UpdateVerifier, url: string, orgId: string): Promise<object> {
    this.logger.log(`[updateOid4vpVerifier] Updating OID4VP verifier for orgId=${orgId || 'N/A'}`);
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const updateVerifier = await this.commonService
        .httpPut(url, verifierDetails, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return updateVerifier;
    } catch (error) {
      this.logger.error(
        `[updateOid4vpVerifier] Error in updating oid4vp verifier in agent service : ${JSON.stringify(error)}`
      );
      throw error;
    }
  }

  async getOid4vpVerifierSession(url: string, orgId: string): Promise<object> {
    this.logger.log(`[getOid4vpVerifierSession] Fetching OID4VP verifier session for orgId=${orgId || 'N/A'}`);
    try {
      const agentToken = await this.getOrgAgentApiKey(orgId);
      const updateVerifier = await this.commonService
        .httpGet(url, { headers: { authorization: agentToken } })
        .then(async (response) => response);
      return updateVerifier;
    } catch (error) {
      this.logger.error(
        `[getOid4vpVerifierSession] Error in getting oid4vp verifier session in agent service : ${JSON.stringify(error)}`
      );
      throw error;
    }
  }

  async createOid4vpVerificationSession(sessionRequest: object, url: string, orgId: string): Promise<object> {
    this.logger.log(
      `[createOid4vpVerificationSession] Creating OID4VP verification session for orgId=${orgId || 'N/A'}`
    );
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const createSession = await this.commonService
        .httpPost(url, sessionRequest, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return createSession;
    } catch (error) {
      this.logger.error(
        `[createOid4vpVerificationSession] Error in creating oid4vp verification session in agent service : ${JSON.stringify(error)}`
      );
      throw error;
    }
  }

  async verifyOid4vpSessionAuthResponse(
    verifyAuthorizationResponse: VerifyAuthorizationResponse,
    url: string,
    orgId: string
  ): Promise<object> {
    this.logger.log(
      `[verifyOid4vpSessionAuthResponse] Verifying OID4VP session auth response for orgId=${orgId || 'N/A'}`
    );
    try {
      const getApiKey = await this.getOrgAgentApiKey(orgId);
      const verifySession = await this.commonService
        .httpPost(url, verifyAuthorizationResponse, { headers: { authorization: getApiKey } })
        .then(async (response) => response);
      return verifySession;
    } catch (error) {
      this.logger.error(
        `[verifyOid4vpSessionAuthResponse] Error in verifying oid4vp session auth response in agent service : ${JSON.stringify(error)}`
      );
      throw error;
    }
  }
}
