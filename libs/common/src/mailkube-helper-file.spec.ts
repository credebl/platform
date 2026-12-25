import { Mailkube } from '@mailkube/mailkube-node';
import { sendWithMailkube } from './mailkube-helper-file';
import { fetchSecrets } from './utils/secretLoader.util';
import { CommonConstants } from './common.constant';
import { EmailDto } from './dtos/email.dto';

jest.mock('@mailkube/mailkube-node');
jest.mock('./utils/secretLoader.util');

const MockedMailkube = Mailkube as jest.MockedClass<typeof Mailkube>;
const mockedFetchSecrets = fetchSecrets as jest.MockedFunction<typeof fetchSecrets>;
const sendMock = jest.fn();

describe('sendWithMailkube', () => {
  const originalApiKey = process.env.MAILKUBE_API_KEY;

  const emailDto: EmailDto = {
    emailFrom: 'sender@example.com',
    emailTo: 'recipient@example.com',
    emailSubject: 'Test email',
    emailText: 'Test message',
    emailHtml: '<p>Test message</p>'
  };

  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env.MAILKUBE_API_KEY;

    MockedMailkube.mockImplementation(() => ({ emails: { send: sendMock } }) as unknown as Mailkube);

    sendMock.mockResolvedValue({ id: 'email-123' });
  });

  afterEach(() => {
    if (originalApiKey === undefined) {
      delete process.env.MAILKUBE_API_KEY;
    } else {
      process.env.MAILKUBE_API_KEY = originalApiKey;
    }
  });

  it('sends email using the secret API key', async () => {
    mockedFetchSecrets.mockResolvedValue({ MAILKUBE_API_KEY: 'secret-key' });

    await expect(sendWithMailkube(emailDto)).resolves.toBe(true);

    expect(mockedFetchSecrets).toHaveBeenCalledWith(CommonConstants.MAILKUBE_API_KEY);
    expect(MockedMailkube).toHaveBeenCalledWith({ apiKey: 'secret-key' });
    expect(sendMock).toHaveBeenCalledWith({
      from: emailDto.emailFrom,
      to: emailDto.emailTo,
      subject: emailDto.emailSubject,
      text: emailDto.emailText,
      html: emailDto.emailHtml,
      attachments: undefined
    });
  });

  it('falls back to the environment API key', async () => {
    mockedFetchSecrets.mockResolvedValue({});
    process.env.MAILKUBE_API_KEY = 'env-key';

    await expect(sendWithMailkube(emailDto)).resolves.toBe(true);

    expect(MockedMailkube).toHaveBeenCalledWith({ apiKey: 'env-key' });
  });

  it('returns false when the API key is missing', async () => {
    mockedFetchSecrets.mockResolvedValue({});

    await expect(sendWithMailkube(emailDto)).resolves.toBe(false);
    expect(MockedMailkube).not.toHaveBeenCalled();
  });

  it('preserves base64 attachments', async () => {
    mockedFetchSecrets.mockResolvedValue({ MAILKUBE_API_KEY: 'secret-key' });

    const attachment = {
      filename: 'qr-code.png',
      content: 'aGVsbG8=',
      contentType: 'image/png'
    };

    await expect(
      sendWithMailkube({
        ...emailDto,
        emailAttachments: [attachment]
      })
    ).resolves.toBe(true);

    expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ attachments: [attachment] }));
  });

  it('returns false when the response has no id', async () => {
    mockedFetchSecrets.mockResolvedValue({ MAILKUBE_API_KEY: 'secret-key' });
    sendMock.mockResolvedValue({});

    await expect(sendWithMailkube(emailDto)).resolves.toBe(false);
  });

  it('returns false when sending fails', async () => {
    mockedFetchSecrets.mockResolvedValue({ MAILKUBE_API_KEY: 'secret-key' });
    sendMock.mockRejectedValue(new Error('rate limited'));

    await expect(sendWithMailkube(emailDto)).resolves.toBe(false);
  });
});
