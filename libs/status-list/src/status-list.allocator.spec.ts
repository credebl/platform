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
function fakePrisma(rows: Row[]) {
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
    prisma: { $transaction: async <T>(fn: (t: typeof tx) => Promise<T>): Promise<T> => fn(tx) }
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

describe('StatusListAllocatorService.markCredentialAllocationsRevokedByEntries', () => {
  const SESSION = '5b0b5d2e-6a1e-4a3c-9d1b-0f5d8a2b7c11';
  const LIST = '8f14e45f-ceea-467a-9a3b-1c2d3e4f5a6b';

  it('marks only the given entries of the session that are not revoked yet', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 2 });
    const service = new StatusListAllocatorService({ issued_oid4vc_credentials: { updateMany } } as never);

    const count = await service.markCredentialAllocationsRevokedByEntries(ORG, SESSION, [
      { listId: LIST, index: 3 },
      { listId: LIST, index: 9 }
    ]);

    expect(count).toBe(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        orgId: ORG,
        issuanceSessionId: SESSION,
        revokedAt: null,
        OR: [
          { listId: LIST, index: 3 },
          { listId: LIST, index: 9 }
        ]
      },
      data: { revokedAt: expect.any(Date) }
    });
  });

  it('changes nothing for an empty list of entries', async () => {
    const updateMany = jest.fn();
    const service = new StatusListAllocatorService({ issued_oid4vc_credentials: { updateMany } } as never);

    expect(await service.markCredentialAllocationsRevokedByEntries(ORG, SESSION, [])).toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
