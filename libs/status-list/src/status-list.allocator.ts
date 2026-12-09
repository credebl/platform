/* eslint-disable camelcase */
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@credebl/prisma-service';
import { issued_oid4vc_credentials } from '@prisma/client';
import { CommonConstants } from '@credebl/common/common.constant';
import { mlDsaAlgorithmForIssuer } from '@credebl/common/utils/pqc-preview.util';
import { randomInt, randomUUID } from 'crypto';

/**
 * The kind of status list an index lives in. An SD-JWT VC points at an IETF Token Status List
 * (`statuslist+jwt`); a W3C VC (`ldp_vc`, `jwt_vc_json-ld`) points at a BitstringStatusListCredential.
 * The agent creates the list on first use in the shape its credential needs and refuses a list of the
 * other kind, so the two must never share a list.
 */
export enum StatusListType {
  TokenStatusList = 'token_status_list',
  BitstringStatusList = 'bitstring_status_list'
}

/** The status list kind a credential format needs; undefined for a format with no status list (mso_mdoc). */
export function statusListTypeForFormat(format: string): StatusListType | undefined {
  switch (format) {
    case 'dc+sd-jwt':
    case 'vc+sd-jwt':
      return StatusListType.TokenStatusList;
    case 'ldp_vc':
    case 'jwt_vc_json-ld':
    case 'jwt_vc_json':
      return StatusListType.BitstringStatusList;
    default:
      return undefined;
  }
}

export class RandomBitmapIndexAllocator {
  private bitmap: Uint8Array;
  private capacity: number;
  private allocatedCount: number;

  constructor(capacity: number, existing?: Uint8Array) {
    this.capacity = capacity;
    this.bitmap = existing ? new Uint8Array(existing) : new Uint8Array(Math.ceil(capacity / 8));

    this.allocatedCount = 0;

    for (const byte of this.bitmap) {
      if (0 !== byte) {
        this.allocatedCount += byte.toString(2).split('1').length - 1;
      }
    }
  }

  private isSet(index: number): boolean {
    const byteIndex = index >> 3;
    const bit = index & 7;
    return 0 !== (this.bitmap[byteIndex] & (1 << bit));
  }

  private set(index: number): void {
    const byteIndex = index >> 3;
    const bit = index & 7;
    this.bitmap[byteIndex] |= 1 << bit;
  }

  private clear(index: number): void {
    const byteIndex = index >> 3;
    const bit = index & 7;
    this.bitmap[byteIndex] &= ~(1 << bit);
  }

  public allocate(): number {
    if (this.allocatedCount === this.capacity) {
      throw new Error('No indexes left');
    }

    const maxRandomAttempts = 32;
    for (let i = 0; i < maxRandomAttempts; i++) {
      const idx = randomInt(this.capacity);
      if (!this.isSet(idx)) {
        this.set(idx);
        this.allocatedCount++;
        return idx;
      }
    }

    const startByte = randomInt(this.bitmap.length);
    for (let i = 0; i < this.bitmap.length; i++) {
      const byteIdx = (startByte + i) % this.bitmap.length;
      if (255 !== this.bitmap[byteIdx]) {
        for (let bit = 0; 8 > bit; bit++) {
          const idx = (byteIdx << 3) + bit;
          if (idx < this.capacity && !this.isSet(idx)) {
            this.set(idx);
            this.allocatedCount++;
            return idx;
          }
        }
      }
    }

    throw new Error('No indexes left');
  }

  public isIndexAllocated(index: number): boolean {
    if (0 > index || index >= this.capacity) {
      throw new Error('Invalid index');
    }
    return this.isSet(index);
  }

  public release(index: number): void {
    if (0 > index || index >= this.capacity) {
      throw new Error('Invalid index');
    }

    if (this.isSet(index)) {
      this.clear(index);
      this.allocatedCount--;
    }
  }

  public export(): Uint8Array {
    return new Uint8Array(this.bitmap);
  }

  public getAllocatedCount(): number {
    return this.allocatedCount;
  }
}

@Injectable()
export class StatusListAllocatorService {
  private readonly logger = new Logger(StatusListAllocatorService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * A W3C Bitstring Status List credential is signed with the JSON-LD suites, which are Ed25519 only, so an issuer whose
   * DID has an ML-DSA (post-quantum) key cannot publish one. Such issuers revoke through a Token Status List (SD-JWT VC).
   */
  private async assertBitstringSupportedForIssuer(orgId: string, issuerDid: string): Promise<void> {
    const record = await this.prisma.org_dids.findFirst({
      where: { orgId, did: issuerDid },
      select: { didDocument: true }
    });
    const algorithm = mlDsaAlgorithmForIssuer(issuerDid, record?.didDocument);
    if (algorithm) {
      throw new BadRequestException(
        `The issuer DID uses an ${algorithm} (post-quantum) key, which cannot sign a W3C Bitstring Status List. Issue a revocable SD-JWT VC instead: it uses a Token Status List.`
      );
    }
  }

  /**
   * Reserves a random free index in the org's active list of `listType` for `issuerDid`, opening a new
   * list when there is none or it is full. Lists made before the kind was recorded (listType null) are
   * never picked: their kind is unknown, and reusing one for the other kind breaks issuance.
   */
  async allocate(
    orgId: string,
    issuerDid: string,
    listType: StatusListType,
    listSize?: number
  ): Promise<{ listId: string; index: number }> {
    if (!orgId || !issuerDid) {
      throw new Error('orgId and issuerDid are required for status list allocation');
    }
    if (!Object.values(StatusListType).includes(listType)) {
      throw new Error(`Unknown status list type: ${listType}`);
    }
    if (StatusListType.BitstringStatusList === listType) {
      await this.assertBitstringSupportedForIssuer(orgId, issuerDid);
    }
    const defaultListSize = CommonConstants.DEFAULT_STATUS_LIST_SIZE;
    return this.prisma.$transaction(async (tx) => {
      // Find active list of this kind or create one
      let activeList = await tx.status_list_allocation.findFirst({
        where: { orgId, issuerDid, listType, isActive: true }
      });

      if (!activeList || activeList.allocatedCount >= activeList.listSize) {
        // Mark inactive if full
        if (activeList) {
          await tx.status_list_allocation.update({
            where: { id: activeList.id },
            data: { isActive: false }
          });
        }

        activeList = await tx.status_list_allocation.create({
          data: {
            orgId,
            issuerDid,
            listType,
            listId: randomUUID(),
            listSize: listSize || defaultListSize,
            allocatedCount: 0,
            bitmap: Buffer.from(new Uint8Array(Math.ceil((listSize || defaultListSize) / 8))),
            isActive: true
          }
        });
      }

      const allocator = new RandomBitmapIndexAllocator(activeList.listSize, new Uint8Array(activeList.bitmap));

      try {
        const index = allocator.allocate();

        // Update database
        await tx.status_list_allocation.update({
          where: { id: activeList.id },
          data: {
            bitmap: Buffer.from(allocator.export()),
            allocatedCount: allocator.getAllocatedCount()
          }
        });

        this.logger.debug(`Allocated index ${index} in ${listType} list ${activeList.listId} for org ${orgId}`);
        return { listId: activeList.listId, index };
      } catch (error) {
        if ('No indexes left' === error.message) {
          // Retry rotation if we hit the race condition limit
          await tx.status_list_allocation.update({
            where: { id: activeList.id },
            data: { isActive: false }
          });
          throw new Error('Retry allocation, list full');
        }
        throw error;
      }
    });
  }

  async saveCredentialAllocation(
    orgId: string,
    credentialId: string,
    listId: string,
    index: number,
    issuanceSessionId: string,
    statusListUri: string
  ): Promise<void> {
    await this.prisma.issued_oid4vc_credentials.create({
      data: {
        orgId,
        credentialId,
        listId,
        index,
        issuanceSessionId,
        statusListUri
      }
    });
  }

  async getCredentialAllocations(orgId: string, issuanceSessionId: string): Promise<issued_oid4vc_credentials[]> {
    return this.prisma.issued_oid4vc_credentials.findMany({
      where: { orgId, issuanceSessionId }
    });
  }

  async markCredentialAllocationsRevoked(orgId: string, issuanceSessionId: string): Promise<number> {
    const result = await this.prisma.issued_oid4vc_credentials.updateMany({
      where: { orgId, issuanceSessionId, revokedAt: null },
      data: { revokedAt: new Date() }
    });

    return result.count;
  }

  async release(listId: string, index: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const allocation = await tx.status_list_allocation.findUnique({
        where: { listId }
      });

      if (!allocation) {
        return;
      }

      const allocator = new RandomBitmapIndexAllocator(allocation.listSize, new Uint8Array(allocation.bitmap));
      allocator.release(index);

      await tx.status_list_allocation.update({
        where: { listId },
        data: {
          bitmap: Buffer.from(allocator.export()),
          allocatedCount: allocator.getAllocatedCount()
        }
      });
    });
  }
}
