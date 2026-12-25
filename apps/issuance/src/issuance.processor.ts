import { OnQueueActive, Process, Processor } from '@nestjs/bull';
import { Job } from 'bull';
import { IssuanceService } from './issuance.service';
import { Logger } from '@nestjs/common';
import { IQueuePayload } from '../interfaces/issuance.interfaces';
import { getBulkIssuanceConcurrency } from './bulk-issuance.config';

@Processor('bulk-issuance')
export class BulkIssuanceProcessor {
  private readonly logger = new Logger('IssueCredentialService');
  constructor(private readonly issuanceService: IssuanceService) {}

  @OnQueueActive()
  onActive(job: Job): void {
    this.logger.log(`Emitting job status${job.id} of type ${job.name} ...`);
  }

  @Process({ concurrency: getBulkIssuanceConcurrency() })
  async issueCredential(job: Job<IQueuePayload>): Promise<void> {
    this.logger.log(`Processing job ${job.id} of type ${job.name} ...`);

    // Awaited so that Bull tracks the row until it is done: it limits how many run at once and re-runs a row lost in a crash
    await this.issuanceService.processIssuanceData(job.data);
  }
}
