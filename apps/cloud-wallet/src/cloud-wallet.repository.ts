import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@credebl/prisma-service';
import { CloudWalletType } from '@credebl/enum/enum';
// eslint-disable-next-line camelcase
import { cloud_wallet_user_info, user } from '@prisma/client';
import {
  ICloudWalletDetails,
  IGetStoredWalletInfo,
  IOid4vpPresentationRecord,
  IStoredWalletDetails,
  IStoreWalletInfo
} from '@credebl/common/interfaces/cloud-wallet.interface';
import { IOid4vpPresentationSummary } from './oid4vp-presentation-history';

@Injectable()
export class CloudWalletRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: Logger
  ) {}

  // eslint-disable-next-line camelcase
  async getCloudWalletDetails(type: CloudWalletType): Promise<cloud_wallet_user_info> {
    try {
      const agentDetails = await this.prisma.cloud_wallet_user_info.findFirstOrThrow({
        where: {
          type
        }
      });
      return agentDetails;
    } catch (error) {
      this.logger.error(`Error in getCloudWalletBaseAgentDetails: ${error.message}`);
      throw error;
    }
  }

  // eslint-disable-next-line camelcase
  async getCloudBaseWallet(): Promise<cloud_wallet_user_info> {
    try {
      return await this.prisma.cloud_wallet_user_info.findFirst({
        where: {
          type: CloudWalletType.BASE_WALLET
        }
      });
    } catch (error) {
      this.logger.error(`Error in getCloudBaseWallet: ${error}`);
      throw error;
    }
  }

  // eslint-disable-next-line camelcase
  async checkUserExist(email: string): Promise<cloud_wallet_user_info> {
    try {
      const agentDetails = await this.prisma.cloud_wallet_user_info.findUnique({
        where: {
          email
        }
      });
      return agentDetails;
    } catch (error) {
      this.logger.error(`Error in getCloudWalletBaseAgentDetails: ${error.message}`);
      throw error;
    }
  }
  // eslint-disable-next-line camelcase
  async storeCloudWalletDetails(cloudWalletDetails: ICloudWalletDetails): Promise<IStoredWalletDetails> {
    try {
      const {
        label,
        lastChangedBy,
        tenantId,
        type,
        userId,
        agentApiKey,
        agentEndpoint,
        email,
        key,
        connectionImageUrl
      } = cloudWalletDetails;

      return await this.prisma.cloud_wallet_user_info.create({
        data: {
          label,
          tenantId,
          email,
          type,
          createdBy: userId,
          lastChangedBy,
          userId,
          agentEndpoint,
          agentApiKey,
          key,
          connectionImageUrl
        },
        select: {
          email: true,
          connectionImageUrl: true,
          createDateTime: true,
          id: true,
          tenantId: true,
          label: true,
          lastChangedDateTime: true
        }
      });
    } catch (error) {
      this.logger.error(`Error in storeCloudWalletDetails: ${error.message}`);
      throw error;
    }
  }

  // eslint-disable-next-line camelcase
  async getCloudSubWallet(userId: string): Promise<cloud_wallet_user_info> {
    try {
      return await this.prisma.cloud_wallet_user_info.findFirst({
        where: {
          userId,
          type: CloudWalletType.SUB_WALLET
        }
      });
    } catch (error) {
      this.logger.error(`Error in getCloudSubWallet: ${error}`);
      throw error;
    }
  }

  async storeCloudWalletInfo(cloudWalletInfoPayload: IStoreWalletInfo): Promise<IGetStoredWalletInfo> {
    try {
      const { agentEndpoint, agentApiKey, email, type, userId, key, createdBy, lastChangedBy } = cloudWalletInfoPayload;
      const walletInfoData = await this.prisma.cloud_wallet_user_info.create({
        data: {
          type,
          agentApiKey,
          agentEndpoint,
          email,
          userId,
          key,
          createdBy,
          lastChangedBy
        },
        select: {
          id: true,
          email: true,
          type: true,
          userId: true,
          agentEndpoint: true
        }
      });
      return walletInfoData;
    } catch (error) {
      this.logger.error(`Error in storeCloudWalletInfo: ${error}`);
      throw error;
    }
  }

  async getUserInfo(email: string): Promise<user> {
    try {
      const userDetails = await this.prisma.user.findUnique({
        where: {
          email
        }
      });
      return userDetails;
    } catch (error) {
      this.logger.error(`Error in getUserInfo: ${error}`);
      throw error;
    }
  }

  async storeOid4vpPresentation(userId: string, summary: IOid4vpPresentationSummary): Promise<void> {
    try {
      await this.prisma.oid4vc_holder_presentation.create({ data: { userId, ...summary } });
    } catch (error) {
      this.logger.error(`Error in storeOid4vpPresentation: ${error}`);
      throw error;
    }
  }

  async getOid4vpPresentations(userId: string, take: number): Promise<IOid4vpPresentationRecord[]> {
    try {
      return await this.prisma.oid4vc_holder_presentation.findMany({
        where: { userId },
        orderBy: { createDateTime: 'desc' },
        take,
        select: {
          id: true,
          verifierClientId: true,
          status: true,
          verifierStatus: true,
          credentialQueryIds: true,
          createDateTime: true
        }
      });
    } catch (error) {
      this.logger.error(`Error in getOid4vpPresentations: ${error}`);
      throw error;
    }
  }
}
