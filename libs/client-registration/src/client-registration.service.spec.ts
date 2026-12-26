import { Test, TestingModule } from '@nestjs/testing';
import { ClientRegistrationService } from './client-registration.service';
import { CommonService } from '@credebl/common';
import { KeycloakUrlService } from '@credebl/keycloak-url';
import { Logger } from '@nestjs/common';

describe('ClientRegistrationService', () => {
  let service: ClientRegistrationService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ClientRegistrationService]
    }).compile();

    service = module.get<ClientRegistrationService>(ClientRegistrationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});

describe('ClientRegistrationService logging', () => {
  const envKeys = ['KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID', 'KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_SECRET', 'KEYCLOAK_REALM'];
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of envKeys) {
      savedEnv[key] = process.env[key];
    }
    process.env.KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID = 'adeya-client-id';
    process.env.KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_SECRET = 'SECRET-VALUE-1';
    process.env.KEYCLOAK_REALM = 'test-realm';
  });

  afterEach(() => {
    for (const key of envKeys) {
      if (undefined === savedEnv[key]) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    jest.restoreAllMocks();
  });

  // Builds a service with the given CommonService mocks and captures every log call made at any level.
  const buildService = (
    commonService: { httpPost?: jest.Mock; httpGet?: jest.Mock; decryptPassword?: jest.Mock },
    logged: string[]
  ): ClientRegistrationService => {
    const keycloakUrlService = {
      GetSATURL: jest.fn().mockResolvedValue('http://keycloak/token'),
      GetClientSecretURL: jest.fn().mockResolvedValue('http://keycloak/secret'),
      GetClientURL: jest.fn().mockResolvedValue('http://keycloak/client'),
      createClientURL: jest.fn().mockResolvedValue('http://keycloak/create-client')
    };
    const built = new ClientRegistrationService(
      commonService as unknown as CommonService,
      keycloakUrlService as unknown as KeycloakUrlService
    );

    const { logger } = built as unknown as { logger: Logger };
    for (const level of ['log', 'debug', 'error', 'warn', 'verbose'] as const) {
      jest.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
        logged.push(JSON.stringify(args));
      });
    }
    return built;
  };

  // An error shaped like an axios failure: the request config carries the secret and the bearer token.
  function leakyError(): Error {
    return Object.assign(new Error('Request failed with status code 401'), {
      config: {
        data: 'client_secret=SECRET-VALUE-1&refresh_token=REFRESH-TOKEN-ERR',
        headers: { Authorization: 'Bearer ACCESS-TOKEN-ERR' }
      }
    });
  }

  it('never writes client secrets or tokens to any log level', async () => {
    const logged: string[] = [];
    // Keycloak token responses use snake_case keys
    // eslint-disable-next-line camelcase
    const tokenResponse = { access_token: 'ACCESS-TOKEN-1', refresh_token: 'REFRESH-TOKEN-1' };
    const decryptPassword = jest.fn(async (value: string) => value);

    // Success paths
    await buildService(
      { httpPost: jest.fn().mockResolvedValue(tokenResponse), decryptPassword },
      logged
    ).getManagementTokenForMobile();

    await buildService(
      { httpPost: jest.fn().mockResolvedValue(tokenResponse), decryptPassword },
      logged
    ).getAccessTokenHolder('REFRESH-TOKEN-IN');

    await buildService(
      {
        httpPost: jest.fn().mockResolvedValue({}),
        httpGet: jest.fn().mockResolvedValue({ value: 'GENERATED-SECRET-1' }),
        decryptPassword
      },
      logged
    ).generateClientSecret('idp-id', 'auth-token');

    await buildService(
      {
        httpPost: jest.fn().mockResolvedValue({}),
        httpGet: jest
          .fn()
          .mockResolvedValueOnce([{ id: 'idp-1', clientId: 'org-1' }])
          .mockResolvedValueOnce({ value: 'GENERATED-SECRET-1' }),
        decryptPassword
      },
      logged
    ).createClient('org-name', 'org-1', 'auth-token');

    await buildService(
      {
        // eslint-disable-next-line camelcase
        httpPost: jest.fn().mockResolvedValue({ data: { client_id: 'app-client-id', client_secret: 'APP-SECRET-1' } }),
        decryptPassword
      },
      logged
    ).registerApplication('app-name', 1, 'auth-token');

    // Error paths: the logged error must not carry the request config
    await expect(
      buildService({ httpPost: jest.fn().mockRejectedValue(leakyError()), decryptPassword }, logged).getManagementToken(
        'client-id',
        'SECRET-VALUE-1'
      )
    ).rejects.toThrow();

    await expect(
      buildService({ httpPost: jest.fn().mockRejectedValue(leakyError()), decryptPassword }, logged).getAccessToken(
        'REFRESH-TOKEN-IN',
        'client-id',
        'SECRET-VALUE-1'
      )
    ).rejects.toThrow();

    const output = logged.join('\n');
    expect(logged.length).toBeGreaterThan(0);
    expect(output).not.toContain('SECRET-VALUE-1');
    expect(output).not.toContain('GENERATED-SECRET-1');
    expect(output).not.toContain('APP-SECRET-1');
    expect(output).not.toContain('ACCESS-TOKEN-1');
    expect(output).not.toContain('ACCESS-TOKEN-ERR');
    expect(output).not.toContain('REFRESH-TOKEN');
  });
});
