import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { EmailService } from './email.service';
import { fetchSecrets } from './utils/secretLoader.util';

jest.mock('./utils/secretLoader.util');

const mockedFetchSecrets = fetchSecrets as jest.MockedFunction<typeof fetchSecrets>;

describe('Mailkube email integration', () => {
  let server: http.Server;
  let capturedRequest: {
    method?: string;
    url?: string;
    authorization?: string;
    body: unknown;
  };

  const originalEnv = { ...process.env };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = '';

      req.on('data', (chunk) => {
        body += chunk.toString();
      });

      req.on('end', () => {
        capturedRequest = {
          method: req.method,
          url: req.url,
          authorization: req.headers.authorization,
          body: JSON.parse(body)
        };

        res.writeHead(200, {
          'Content-Type': 'application/json'
        });

        res.end(
          JSON.stringify({
            id: 'email-123',
            isScheduled: false,
            idempotentReplayed: false
          })
        );
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });

    const address = server.address() as AddressInfo;

    process.env.MAILKUBE_BASE_URL = `http://127.0.0.1:${address.port}`;
    process.env.EMAIL_PROVIDER = 'mailkube';
    process.env.MAILKUBE_API_KEY = 'test-api-key';

    mockedFetchSecrets.mockResolvedValue({});
  });

  afterAll(async () => {
    process.env = originalEnv;

    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  });

  it('sends an email with attachments through the real SDK', async () => {
    const service = new EmailService();

    const attachment = {
      filename: 'qr-code.png',
      content: 'aGVsbG8=',
      contentType: 'image/png'
    };

    const result = await service.sendEmail({
      emailFrom: 'sender@example.com',
      emailTo: 'recipient@example.com',
      emailSubject: 'Invitation',
      emailText: 'Your invitation',
      emailHtml: '<p>Your invitation</p>',
      emailAttachments: [attachment]
    });

    expect(result).toBe(true);
    expect(capturedRequest.method).toBe('POST');
    expect(capturedRequest.url).toBe('/emails');
    expect(capturedRequest.authorization).toBe('Bearer test-api-key');

    expect(capturedRequest.body).toEqual(
      expect.objectContaining({
        subject: 'Invitation',
        attachments: [
          {
            filename: attachment.filename,
            content: attachment.content,
            ['content_type']: attachment.contentType
          }
        ]
      })
    );
  });
});
