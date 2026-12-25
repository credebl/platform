import { BulkIssuanceProcessor } from './issuance.processor';
import { IQueuePayload } from '../interfaces/issuance.interfaces';
import { IssuanceService } from './issuance.service';
import { Job } from 'bull';
import { SchemaType } from '@credebl/enum/enum';

const emit = jest.fn();
jest.mock('socket.io-client', () => ({ io: jest.fn(() => ({ emit })) }));
jest.mock('cache-manager-ioredis-yet', () => ({ redisStore: jest.fn(async () => ({ del: jest.fn() })) }));

const FILE_ID = 'file-1';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const build = (): { service: any; repository: Record<string, jest.Mock>; offer: jest.Mock } => {
  const issued = new Set<string>();
  const repository = {
    getAgentEndPoint: jest.fn().mockResolvedValue({ organisation: { name: 'org' }, orgDid: 'did:example:org' }),
    isFileDataIssued: jest.fn(async (id: string) => issued.has(id)),
    deleteFileDataByJobId: jest.fn(async (id: string) => issued.add(id)),
    updateFileUploadData: jest.fn().mockResolvedValue({}),
    countErrorsForFile: jest.fn().mockResolvedValue(0),
    updateFileUploadDetails: jest.fn().mockResolvedValue({})
  };
  const offer = jest.fn().mockResolvedValue(true);
  const service = Object.create(IssuanceService.prototype);
  Object.assign(service, {
    logger: { debug: jest.fn(), log: jest.fn(), error: jest.fn() },
    processedRows: new Map(),
    issuanceRepository: repository,
    outOfBandCredentialOffer: offer
  });
  return { service, repository, offer };
};

const row = (id: string, totalJobs: number): IQueuePayload => {
  const payload = {
    id,
    jobId: 'bulk-1',
    totalJobs,
    fileUploadId: FILE_ID,
    orgId: 'org-1',
    clientId: 'client-1',
    cacheId: 'cache-1',
    credentialType: SchemaType.INDY,
    // eslint-disable-next-line camelcase
    credential_data: { email_identifier: `${id}@example.com`, name: id },
    isRetry: false,
    isLastData: false
  };
  return payload as unknown as IQueuePayload;
};

const deferred = (): { promise: Promise<boolean>; resolve: (value: boolean) => void } => {
  let resolve: (value: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('Bulk issuance rows', () => {
  beforeEach(() => jest.clearAllMocks());

  it('keeps the queue job open until the row is processed', async () => {
    const work = deferred();
    const processor = new BulkIssuanceProcessor({
      processIssuanceData: () => work.promise
    } as unknown as IssuanceService);
    let closed = false;
    const job = processor.issueCredential({ id: 1, name: 'row', data: row('a', 1) } as unknown as Job<IQueuePayload>);
    void job.then(() => {
      closed = true;
    });

    await new Promise(setImmediate);
    expect(closed).toBe(false);

    work.resolve(true);
    await job;
    expect(closed).toBe(true);
  });

  it('fails the queue job when processing throws', async () => {
    const processor = new BulkIssuanceProcessor({
      processIssuanceData: jest.fn().mockRejectedValue(new Error('database down'))
    } as unknown as IssuanceService);

    await expect(
      processor.issueCredential({ id: 1, name: 'row', data: row('a', 1) } as unknown as Job<IQueuePayload>)
    ).rejects.toThrow('database down');
  });

  it('closes the file only after the slowest row, even if a later row finishes first', async () => {
    const { service, repository, offer } = build();
    const slow = deferred();
    offer.mockImplementationOnce(() => slow.promise);

    const first = service.processIssuanceData(row('slow', 2));
    await service.processIssuanceData(row('fast', 2));
    expect(repository.updateFileUploadDetails).not.toHaveBeenCalled();

    slow.resolve(true);
    await first;
    expect(repository.updateFileUploadDetails).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('bulk-issuance-process-completed', {
      clientId: 'client-1',
      fileUploadId: FILE_ID
    });
    expect(service.processedRows.size).toBe(0);
  });

  it('does not send a second offer, or count the row twice, when an issued row runs again', async () => {
    const { service, repository, offer } = build();

    await service.processIssuanceData(row('a', 2));
    await service.processIssuanceData(row('a', 2));

    expect(offer).toHaveBeenCalledTimes(1);
    expect(repository.updateFileUploadDetails).not.toHaveBeenCalled();
  });

  it('keeps an issued row successful when it runs again while the agent lookup and the database update would fail', async () => {
    const { service, repository, offer } = build();
    repository.isFileDataIssued.mockResolvedValueOnce(true);
    repository.getAgentEndPoint.mockRejectedValue(new Error('no agent'));
    repository.deleteFileDataByJobId.mockRejectedValue(new Error('database down'));

    await service.processIssuanceData(row('a', 1));

    expect(offer).not.toHaveBeenCalled();
    expect(repository.updateFileUploadData).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'a', isError: false })
    );
    expect(repository.updateFileUploadDetails).toHaveBeenCalledTimes(1);
  });

  it('records the row as failed and still closes the file when the agent lookup fails', async () => {
    const { service, repository, offer } = build();
    repository.getAgentEndPoint.mockRejectedValueOnce(new Error('no agent'));

    await service.processIssuanceData(row('a', 1));

    expect(offer).not.toHaveBeenCalled();
    expect(repository.updateFileUploadData).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'a', isError: true })
    );
    expect(repository.updateFileUploadDetails).toHaveBeenCalledTimes(1);
  });

  it('still closes the file when saving a row result fails', async () => {
    const { service, repository } = build();
    repository.updateFileUploadData.mockRejectedValueOnce(new Error('database down'));

    await service.processIssuanceData(row('a', 1));

    expect(repository.updateFileUploadDetails).toHaveBeenCalledTimes(1);
  });
});
