import { IssuanceService } from './issuance.service';

// Regression: sendEmailForCredentialOffer runs concurrently for each CSV/email row.
// It must not share a mutable email payload between calls.
describe('IssuanceService.sendEmailForCredentialOffer concurrency', () => {
  beforeAll((): void => {
    process.env.DEEPLINK_DOMAIN = 'https://link.example.com';
  });

  const rows = ['alice@example.com', 'bob@example.com', 'carol@example.com'];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const build = (): { service: any; sendEmail: jest.Mock } => {
    const sendEmail = jest.fn().mockResolvedValue(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service: any = Object.create(IssuanceService.prototype);
    service.logger = { debug: jest.fn(), log: jest.fn(), error: jest.fn() };
    service.counter = 0;
    service.emailService = { sendEmail };
    service.issuanceRepository = {
      getPlatformConfigDetails: jest.fn().mockResolvedValue({ emailFrom: 'from@example.com' }),
      getInvitationDidByOrgId: jest.fn()
    };
    service._outOfBandCredentialOffer = jest.fn(async (payload: { comment: string }) => {
      // yield so concurrent calls interleave
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { response: { invitationUrl: `https://invite/${payload.comment}`, credentialRequestThId: payload.comment } };
    });
    service.storeIssuanceObjectReturnUrl = jest.fn(async (url: string) => {
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 10));
      return `https://short/${url.split('/').pop()}`;
    });
    service.outOfBandIssuance = {
      outOfBandIssuance: jest.fn((emailId: string, _org: string, deepLink: string) => `<a href="${deepLink}">${emailId}</a>`)
    };
    return { service, sendEmail };
  };

  it('sends each row to its own recipient with its own link', async () => {
    const { service, sendEmail } = build();

    await Promise.all(
      rows.map((emailId, index) => service.sendEmailForCredentialOffer({
          iterator: { emailId },
          emailId,
          index,
          credentialType: 'indy',
          protocolVersion: 'v2',
          attributes: [],
          credentialDefinitionId: 'cd',
          outOfBandCredential: {},
          comment: emailId,
          organisation: { name: 'org' },
          errors: [],
          url: 'u',
          orgId: 'o',
          organizationDetails: { name: 'org' },
          platformName: 'CREDEBL'
        })
      )
    );

    expect(sendEmail).toHaveBeenCalledTimes(rows.length);
    const sent = sendEmail.mock.calls.map(([payload]) => payload);
    expect(sent.map((p) => p.emailTo).sort()).toEqual([...rows].sort());
    for (const payload of sent) {
      // each payload's html carries the same recipient it is addressed to, and a link made from that row
      expect(payload.emailHtml).toContain(`>${payload.emailTo}<`);
      expect(payload.emailHtml).toContain(`https://short/${payload.emailTo}`);
    }
    expect(new Set(sent).size).toBe(rows.length);
  });
});
