/* eslint-disable camelcase */
import { StatusListAllocatorService, StatusListType, statusListTypeForFormat } from './status-list.allocator';

interface Row {
  id: string;
  orgId: string;
  issuerDid: string;
  listType: string | null;
  listId: string;
  listSize: number;
  allocatedCount: number;
  bitmap: Buffer;
  isActive: boolean;
}

/** A Prisma stand-in holding status_list_allocation rows in memory, enough for allocate(). */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function fakePrisma(rows: Row[], didDocuments: Record<string, unknown> = {}) {
  let next = rows.length;
  const table = {
    findFirst: jest.fn(
      async ({ where }: { where: Partial<Row> }) =>
        rows.find((row) => Object.entries(where).every(([key, value]) => row[key as keyof Row] === value)) ?? null
    ),
    create: jest.fn(async ({ data }: { data: Omit<Row, 'id'> }) => {
      const row = { id: `row-${next++}`, ...data } as Row;
      rows.push(row);
      return row;
    }),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
      const row = rows.find((r) => r.id === where.id);
      Object.assign(row, data);
      return row;
    })
  };
  const tx = { status_list_allocation: table };
  return {
    table,
    prisma: {
      $transaction: async <T>(fn: (t: typeof tx) => Promise<T>): Promise<T> => fn(tx),
      org_dids: {
        findFirst: jest.fn(async ({ where }: { where: { did: string } }) => {
          const found = where.did in didDocuments;
          return found ? { didDocument: didDocuments[where.did] } : null;
        })
      }
    }
  };
}

const ORG = '42d7d772-fc7d-4c1a-b8d4-c66252c6bd62';
const DID = 'did:key:z6MkIssuer';

function row(overrides: Partial<Row>): Row {
  return {
    id: 'existing',
    orgId: ORG,
    issuerDid: DID,
    listType: null,
    listId: 'legacy-list',
    listSize: 64,
    allocatedCount: 0,
    bitmap: Buffer.alloc(8),
    isActive: true,
    ...overrides
  };
}

describe('statusListTypeForFormat', () => {
  it('maps SD-JWT VCs to a token status list and W3C VCs to a bitstring list', () => {
    expect(statusListTypeForFormat('dc+sd-jwt')).toBe(StatusListType.TokenStatusList);
    expect(statusListTypeForFormat('ldp_vc')).toBe(StatusListType.BitstringStatusList);
    expect(statusListTypeForFormat('jwt_vc_json-ld')).toBe(StatusListType.BitstringStatusList);
    expect(statusListTypeForFormat('mso_mdoc')).toBeUndefined();
  });
});

describe('StatusListAllocatorService.allocate', () => {
  it('puts an SD-JWT and a W3C credential of one offer on different lists', async () => {
    const { prisma } = fakePrisma([]);
    const service = new StatusListAllocatorService(prisma as never);

    const sdJwt = await service.allocate(ORG, DID, StatusListType.TokenStatusList, 64);
    const w3c = await service.allocate(ORG, DID, StatusListType.BitstringStatusList, 64);
    const sdJwtAgain = await service.allocate(ORG, DID, StatusListType.TokenStatusList, 64);

    expect(w3c.listId).not.toBe(sdJwt.listId);
    expect(sdJwtAgain.listId).toBe(sdJwt.listId);
    expect(sdJwtAgain.index).not.toBe(sdJwt.index);
  });

  it('records the kind on a new list and never reuses a list whose kind is unknown', async () => {
    const rows = [row({})];
    const { prisma, table } = fakePrisma(rows);
    const service = new StatusListAllocatorService(prisma as never);

    const allocation = await service.allocate(ORG, DID, StatusListType.BitstringStatusList, 64);

    expect(allocation.listId).not.toBe('legacy-list');
    expect(table.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ listType: StatusListType.BitstringStatusList }) })
    );
    expect(rows[0].allocatedCount).toBe(0);
  });

  it('reuses the active list of the same kind', async () => {
    const rows = [row({ listType: StatusListType.TokenStatusList, listId: 'token-list' })];
    const { prisma, table } = fakePrisma(rows);
    const service = new StatusListAllocatorService(prisma as never);

    const allocation = await service.allocate(ORG, DID, StatusListType.TokenStatusList, 64);

    expect(allocation.listId).toBe('token-list');
    expect(table.create).not.toHaveBeenCalled();
    expect(rows[0].allocatedCount).toBe(1);
  });

  it('refuses an unknown list kind', async () => {
    const { prisma } = fakePrisma([]);
    const service = new StatusListAllocatorService(prisma as never);

    await expect(service.allocate(ORG, DID, 'mdoc' as StatusListType)).rejects.toThrow('Unknown status list type');
  });
});

describe('StatusListAllocatorService.allocate with an ML-DSA (post-quantum) issuer', () => {
  const ML_DSA_WEB_DID = 'did:web:issuer.example.com';
  const mlDsaWebDocument = {
    id: ML_DSA_WEB_DID,
    verificationMethod: [
      {
        id: `${ML_DSA_WEB_DID}#key-1`,
        type: 'JsonWebKey2020',
        controller: ML_DSA_WEB_DID,
        publicKeyJwk: { kty: 'AKP', alg: 'ML-DSA-65', pub: 'AAAA' }
      }
    ]
  };
  // did:key with the draft ML-DSA-44 multicodec (0x1210, varint 0x90 0x24) in a base64url multibase.
  const ML_DSA_KEY_DID = `did:key:u${Buffer.from([0x90, 0x24, 1, 2, 3, 4]).toString('base64url')}`;

  it('refuses a W3C Bitstring Status List for an ML-DSA did:web issuer', async () => {
    const { prisma, table } = fakePrisma([], { [ML_DSA_WEB_DID]: mlDsaWebDocument });
    const service = new StatusListAllocatorService(prisma as never);

    await expect(service.allocate(ORG, ML_DSA_WEB_DID, StatusListType.BitstringStatusList, 64)).rejects.toThrow(
      'Token Status List'
    );
    expect(table.create).not.toHaveBeenCalled();
  });

  it('refuses a W3C Bitstring Status List for an ML-DSA did:key, even without a stored document', async () => {
    const { prisma } = fakePrisma([]);
    const service = new StatusListAllocatorService(prisma as never);

    await expect(service.allocate(ORG, ML_DSA_KEY_DID, StatusListType.BitstringStatusList, 64)).rejects.toThrow(
      'ML-DSA-44'
    );
  });

  it('allocates a Token Status List for an ML-DSA issuer', async () => {
    const { prisma } = fakePrisma([], { [ML_DSA_WEB_DID]: mlDsaWebDocument });
    const service = new StatusListAllocatorService(prisma as never);

    const allocation = await service.allocate(ORG, ML_DSA_WEB_DID, StatusListType.TokenStatusList, 64);

    expect(allocation.listId).toBeDefined();
    expect(prisma.org_dids.findFirst).not.toHaveBeenCalled();
  });

  it('still allocates a Bitstring Status List for a classical issuer', async () => {
    const { prisma } = fakePrisma([], {
      [DID]: { verificationMethod: [{ type: 'Ed25519VerificationKey2020', publicKeyMultibase: 'z6MkIssuer' }] }
    });
    const service = new StatusListAllocatorService(prisma as never);

    await expect(service.allocate(ORG, DID, StatusListType.BitstringStatusList, 64)).resolves.toBeDefined();
  });
});
