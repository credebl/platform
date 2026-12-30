import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { SignDataDto } from './agent-service.dto';

async function invalidFields(body: Record<string, unknown>): Promise<string[]> {
  const errors = await validate(plainToInstance(SignDataDto, body));
  function flatten(list: typeof errors, prefix = ''): string[] {
    return list.flatMap((error) => [
      ...(error.constraints ? [`${prefix}${error.property}`] : []),
      ...flatten(error.children ?? [], `${prefix}${error.property}.`)
    ]);
  }
  return flatten(errors);
}

describe('SignDataDto for sdJwt', () => {
  const payload = { vct: 'DTD-Invoice-1.0.0', invoiceNumber: 'INV-1' };

  it('accepts an SD-JWT VC, keeping its claims', async () => {
    const body = {
      dataTypeToSign: 'sdJwt',
      sdJwtPayload: {
        payload,
        disclosureFrame: { _sd: ['invoiceNumber'] },
        holder: { method: 'did', didUrl: 'did:web:wallet.example.com#key-1' },
        issuerDid: 'did:web:issuer.example.com'
      }
    };

    expect(await invalidFields(body)).toEqual([]);
    expect(plainToInstance(SignDataDto, body).sdJwtPayload.payload).toEqual(payload);
  });

  it('requires the payload', async () => {
    expect(await invalidFields({ dataTypeToSign: 'sdJwt' })).toEqual(['sdJwtPayload']);
    expect(await invalidFields({ dataTypeToSign: 'sdJwt', sdJwtPayload: {} })).toEqual(['sdJwtPayload.payload']);
  });

  it('requires vct', async () => {
    const withoutVct = { dataTypeToSign: 'sdJwt', sdJwtPayload: { payload: { amount: 1 } } };
    expect(await invalidFields(withoutVct)).toEqual(['sdJwtPayload.payload.vct']);
  });

  it('refuses null and unknown fields', async () => {
    const withNulls = { dataTypeToSign: 'sdJwt', sdJwtPayload: { payload, disclosureFrame: null, holder: null } };
    expect(await invalidFields(withNulls)).toEqual(['sdJwtPayload.disclosureFrame', 'sdJwtPayload.holder']);
    const misspelt = {
      dataTypeToSign: 'sdJwt',
      sdJwtPayload: { payload, disclosureFrames: { _sd: ['invoiceNumber'] } }
    };
    expect(await invalidFields(misspelt)).toEqual(['sdJwtPayload']);
  });

  it('refuses a holder without a DID key', async () => {
    expect(
      await invalidFields({ dataTypeToSign: 'sdJwt', sdJwtPayload: { payload, holder: { method: 'jwk' } } })
    ).toEqual(['sdJwtPayload.holder.method', 'sdJwtPayload.holder.didUrl']);
  });

  it('refuses arrays, which nested validation would let through when empty', async () => {
    expect(await invalidFields({ dataTypeToSign: 'sdJwt', sdJwtPayload: [] })).toEqual(['sdJwtPayload']);
    const withHolderArray = { dataTypeToSign: 'sdJwt', sdJwtPayload: { payload, holder: [] } };
    expect(await invalidFields(withHolderArray)).toEqual(['sdJwtPayload.holder']);
  });

  it('does not require sdJwtPayload for the other types', async () => {
    expect(await invalidFields({ dataTypeToSign: 'rawData', rawPayload: { data: 'x' } })).toEqual([]);
  });
});
