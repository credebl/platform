import {
  buildCredentialConfigurationsSupported,
  buildJwtVcJsonLdCredentialConfig,
  buildLdpVcCredentialConfig,
  buildMdocCredentialConfig,
  buildSdJwtCredentialConfig
} from './issuer.metadata';

const baseTemplate = { vct: 'https://example.com/Test', attributes: [] };
function bindingMethods(config: Record<string, { cryptographic_binding_methods_supported: string[] }>): string[] {
  return Object.values(config)[0].cryptographic_binding_methods_supported;
}

describe('cryptographic_binding_methods_supported', () => {
  it('defaults ldp_vc to did:key and did:web', () => {
    expect(bindingMethods(buildLdpVcCredentialConfig('Test', baseTemplate))).toEqual(['did:key', 'did:web']);
  });

  it('keeps the SD-JWT and jwt_vc_json-ld defaults', () => {
    const defaults = ['did:key', 'did:web', 'did:jwk', 'jwk'];
    expect(bindingMethods(buildSdJwtCredentialConfig('Test', baseTemplate))).toEqual(defaults);
    expect(bindingMethods(buildJwtVcJsonLdCredentialConfig('Test', baseTemplate))).toEqual(defaults);
  });

  it('uses the per-template list when provided, without duplicates', () => {
    const template = { ...baseTemplate, cryptographicBindingMethods: ['did:web', 'did:cheqd', 'did:web'] };
    const expected = ['did:web', 'did:cheqd'];
    expect(bindingMethods(buildLdpVcCredentialConfig('Test', template))).toEqual(expected);
    expect(bindingMethods(buildSdJwtCredentialConfig('Test', template))).toEqual(expected);
    expect(bindingMethods(buildJwtVcJsonLdCredentialConfig('Test', template))).toEqual(expected);
  });

  it('falls back to defaults for an empty list', () => {
    const template = { ...baseTemplate, cryptographicBindingMethods: [] };
    expect(bindingMethods(buildLdpVcCredentialConfig('Test', template))).toEqual(['did:key', 'did:web']);
  });
});

describe('issuer-level default binding methods', () => {
  const row = (name: string, format: string, attributes: object): Record<string, unknown> => ({
    name,
    format,
    attributes,
    appearance: {}
  });

  it('applies the issuer default to templates without their own list, and lets a template override it', () => {
    const configs = buildCredentialConfigurationsSupported(
      [
        row('plain', 'ldp_vc', baseTemplate),
        row('custom', 'ldp_vc', { ...baseTemplate, cryptographicBindingMethods: ['did:key'] })
      ],
      ['did:web', 'did:polygon']
    );
    expect(configs['plain-ldp-vc'].cryptographic_binding_methods_supported).toEqual(['did:web', 'did:polygon']);
    expect(configs['custom-ldp-vc'].cryptographic_binding_methods_supported).toEqual(['did:key']);
  });

  it('falls back to the per-format defaults when the issuer has none', () => {
    const configs = buildCredentialConfigurationsSupported([row('plain', 'ldp_vc', baseTemplate)], []);
    expect(configs['plain-ldp-vc'].cryptographic_binding_methods_supported).toEqual(['did:key', 'did:web']);
  });

  it('leaves mso_mdoc on jwk', () => {
    const configs = buildCredentialConfigurationsSupported(
      [row('mdl', 'mso_mdoc', { doctype: 'org.iso.18013.5.1.mDL', namespaces: [] })],
      ['did:web']
    );
    expect(Object.values(configs)[0].cryptographic_binding_methods_supported).toEqual(['jwk']);
  });

  it('advertises COSE algorithm numbers for mso_mdoc', () => {
    const configs = buildCredentialConfigurationsSupported(
      [row('mdl', 'mso_mdoc', { doctype: 'org.iso.18013.5.1.mDL', namespaces: [] })],
      []
    );
    expect(Object.values(configs)[0].credential_signing_alg_values_supported).toEqual([-7]);
  });
});

describe('proof_signing_alg_values_supported', () => {
  function proofAlgs(config: Record<string, unknown>): unknown {
    const [entry] = Object.values(config) as {
      proof_types_supported?: { jwt?: { proof_signing_alg_values_supported?: unknown } };
    }[];
    return entry.proof_types_supported?.jwt?.proof_signing_alg_values_supported;
  }

  it('lets SD-JWT and jwt_vc_json-ld holders prove possession with an RSA key (RS256)', () => {
    expect(proofAlgs(buildSdJwtCredentialConfig('Test', baseTemplate))).toEqual(['ES256', 'EdDSA', 'RS256']);
    expect(proofAlgs(buildJwtVcJsonLdCredentialConfig('Test', baseTemplate))).toEqual(['ES256', 'EdDSA', 'RS256']);
  });

  it('keeps mso_mdoc device keys on ES256 and EdDSA', () => {
    const config = buildMdocCredentialConfig('mdl', { doctype: 'org.iso.18013.5.1.mDL', namespaces: [] });
    expect(proofAlgs(config)).toEqual(['ES256', 'EdDSA']);
  });
});

describe('ML-DSA (post-quantum) preview', () => {
  const row = (name: string, format: string, attributes: object, signerOption?: string): Record<string, unknown> => ({
    name,
    format,
    attributes,
    appearance: {},
    signerOption
  });
  const mdocTemplate = { doctype: 'org.iso.18013.5.1.mDL', namespaces: [] };
  const allFormats = (signerOption?: string): Record<string, unknown>[] => [
    row('sd', 'dc+sd-jwt', baseTemplate, signerOption),
    row('jwt', 'jwt_vc_json-ld', baseTemplate, signerOption),
    row('ldp', 'ldp_vc', baseTemplate, signerOption),
    row('mdl', 'mso_mdoc', mdocTemplate, signerOption)
  ];
  const proofAlgs = (config: { proof_types_supported?: Record<string, unknown> }): unknown =>
    (config.proof_types_supported?.jwt as { proof_signing_alg_values_supported?: unknown })
      ?.proof_signing_alg_values_supported;

  it('changes nothing while the preview is off, even for an ML-DSA issuer DID', () => {
    const off = buildCredentialConfigurationsSupported(allFormats('DID'), [], {
      pqcPreviewEnabled: false,
      issuerDidAlgorithm: 'ML-DSA-65'
    });
    expect(off).toEqual(buildCredentialConfigurationsSupported(allFormats('DID'), []));
  });

  it('advertises the issuer DID algorithm for DID-signed SD-JWT VC and jwt_vc_json-ld', () => {
    const configs = buildCredentialConfigurationsSupported(allFormats('DID'), [], {
      pqcPreviewEnabled: true,
      issuerDidAlgorithm: 'ML-DSA-65'
    });
    expect(configs['sd-sdjwt'].credential_signing_alg_values_supported).toEqual(['ML-DSA-65']);
    expect(configs['jwt-jwt-vc-json-ld'].credential_signing_alg_values_supported).toEqual(['ML-DSA-65']);
  });

  it('never changes mso_mdoc or ldp_vc', () => {
    const configs = buildCredentialConfigurationsSupported(allFormats('DID'), [], {
      pqcPreviewEnabled: true,
      issuerDidAlgorithm: 'ML-DSA-65'
    });
    expect(configs['mdl-mdoc'].credential_signing_alg_values_supported).toEqual([-7]);
    expect(proofAlgs(configs['mdl-mdoc'])).toEqual(['ES256', 'EdDSA']);
    expect(configs['ldp-ldp-vc'].credential_signing_alg_values_supported).toEqual([
      'Ed25519Signature2018',
      'Ed25519Signature2020',
      'EdDSA'
    ]);
  });

  it('keeps ES256 for templates signed with an X.509 certificate', () => {
    const configs = buildCredentialConfigurationsSupported(allFormats('X509_P256'), [], {
      pqcPreviewEnabled: true,
      issuerDidAlgorithm: 'ML-DSA-65'
    });
    expect(configs['sd-sdjwt'].credential_signing_alg_values_supported).toEqual(['ES256']);
  });

  it('accepts ML-DSA holder proofs after the classical algorithms, for a classical issuer too', () => {
    const configs = buildCredentialConfigurationsSupported(allFormats('DID'), [], { pqcPreviewEnabled: true });
    expect(configs['sd-sdjwt'].credential_signing_alg_values_supported).toEqual(['ES256']);
    expect(proofAlgs(configs['sd-sdjwt'])).toEqual(['ES256', 'EdDSA', 'RS256', 'ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87']);
    expect(proofAlgs(configs['jwt-jwt-vc-json-ld'])).toEqual([
      'ES256',
      'EdDSA',
      'RS256',
      'ML-DSA-44',
      'ML-DSA-65',
      'ML-DSA-87'
    ]);
  });
});
