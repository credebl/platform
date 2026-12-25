import { Test, TestingModule } from '@nestjs/testing';
import { ClientRegistrationService } from './client-registration.service';
import { CommonService } from '@credebl/common';
import { KeycloakUrlService } from '@credebl/keycloak-url';

describe('ClientRegistrationService', () => {
  let service: ClientRegistrationService;
  const commonService = {
    httpGet: jest.fn(),
    httpPost: jest.fn()
  };
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    jest.resetAllMocks();
    process.env.KEYCLOAK_DOMAIN = 'https://keycloak.example/';
    process.env.KEYCLOAK_REALM = 'custom-realm';

    const module: TestingModule = await Test.createTestingModule({
      providers: [ClientRegistrationService, KeycloakUrlService, { provide: CommonService, useValue: commonService }]
    }).compile();

    service = module.get<ClientRegistrationService>(ClientRegistrationService);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('reads the client secret from the configured realm', async () => {
    commonService.httpGet
      .mockResolvedValueOnce([{ id: 'client-uuid', clientId: 'org-client' }])
      .mockResolvedValueOnce({ value: 'secret' });

    const result = await service.getClientIdAndSecret('org-client', 'token');

    expect(result).toEqual({ clientId: 'org-client', clientSecret: 'secret' });
    expect(commonService.httpGet).toHaveBeenNthCalledWith(
      2,
      'https://keycloak.example/admin/realms/custom-realm/clients/client-uuid/client-secret',
      expect.anything()
    );
  });

  it('requests the holder access token from the configured realm', async () => {
    process.env.KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID = 'adeya-client';
    process.env.KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_SECRET = 'adeya-secret';
    commonService.httpPost.mockResolvedValueOnce({});

    await service.getAccessTokenHolder('refresh');

    expect(commonService.httpPost).toHaveBeenCalledWith(
      'https://keycloak.example/realms/custom-realm/protocol/openid-connect/token',
      expect.any(String),
      expect.anything()
    );
  });
});
