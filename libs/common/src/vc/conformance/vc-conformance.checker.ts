import { VC_CONTEXT_V1, VC_CONTEXT_V2, VCVersion } from '../vc';

/**
 * Dependency-free structural checker for the shape of a Verifiable Credential (before securing).
 *
 * Every rule has an id so a failing test names the requirement. It checks structure only: it does
 * not expand JSON-LD, resolve contexts, verify proofs or validate the credential subject.
 *
 * Rules are taken from W3C VC Data Model 2.0 (https://www.w3.org/TR/vc-data-model-2.0/) for `v2`
 * and from VC Data Model 1.1 (https://www.w3.org/TR/vc-data-model/) for `v1` / `v1.1`.
 */
export interface ConformanceOptions {
  /** OID4VC payloads leave `issuer` to the agent-controller, which fills it in when signing. */
  issuerFilledByAgent?: boolean;
}

export interface ConformanceViolation {
  rule: string;
  message: string;
}

const DATE_TIME_STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const URL_LIKE = /^[a-zA-Z][a-zA-Z0-9+.-]*:\S+$/;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => 'object' === typeof value && null !== value && !Array.isArray(value);

function checkDate(violations: ConformanceViolation[], rule: string, field: string, value: unknown): void {
  if ('string' !== typeof value || !DATE_TIME_STAMP.test(value) || Number.isNaN(Date.parse(value))) {
    violations.push({ rule, message: `${field} must be an XML Schema dateTimeStamp (with time zone), got ${String(value)}` });
  }
}

function checkCommon(vc: Json, version: VCVersion, options: ConformanceOptions, violations: ConformanceViolation[]): void {
  const base = 'v2' === version ? VC_CONTEXT_V2 : VC_CONTEXT_V1;
  const other = 'v2' === version ? VC_CONTEXT_V1 : VC_CONTEXT_V2;
  const context = vc['@context'];

  if (!Array.isArray(context) || 0 === context.length) {
    violations.push({ rule: 'context-array', message: '@context must be a non-empty array' });
  } else {
    if (base !== context[0]) {
      violations.push({ rule: 'context-first', message: `the first @context item must be ${base}` });
    }
    if (context.includes(other)) {
      violations.push({ rule: 'context-no-mixing', message: `@context must not contain ${other}` });
    }
    if (new Set(context.filter((c) => 'string' === typeof c)).size !== context.filter((c) => 'string' === typeof c).length) {
      violations.push({ rule: 'context-no-duplicates', message: '@context must not repeat a URL' });
    }
    for (const entry of context) {
      if (!(('string' === typeof entry && URL_LIKE.test(entry)) || isObject(entry))) {
        violations.push({ rule: 'context-entry', message: '@context entries must be URLs or objects' });
      }
    }
  }

  const types = vc.type;
  if (!Array.isArray(types) || !types.includes('VerifiableCredential')) {
    violations.push({ rule: 'type', message: 'type must be an array that includes VerifiableCredential' });
  }

  if (!options.issuerFilledByAgent) {
    const { issuer } = vc;
    const issuerId = isObject(issuer) ? issuer.id : issuer;
    if ('string' !== typeof issuerId || !URL_LIKE.test(issuerId)) {
      violations.push({ rule: 'issuer', message: 'issuer must be a URL or an object with a URL id' });
    }
  }

  const subject = vc.credentialSubject;
  const subjects = Array.isArray(subject) ? subject : [subject];
  if (0 === subjects.length || !subjects.every((s) => isObject(s))) {
    violations.push({ rule: 'credential-subject', message: 'credentialSubject must be an object or a non-empty array of objects' });
  }
}

export function checkVcdm2(vc: Json, options: ConformanceOptions = {}): ConformanceViolation[] {
  const violations: ConformanceViolation[] = [];
  checkCommon(vc, 'v2', options, violations);

  for (const legacy of ['issuanceDate', 'expirationDate']) {
    if (legacy in vc) {
      violations.push({ rule: 'no-vc11-dates', message: `${legacy} is not part of VC 2.0` });
    }
  }
  for (const field of ['validFrom', 'validUntil']) {
    if (field in vc) {
      checkDate(violations, 'valid-date-format', field, vc[field]);
    }
  }
  if ('string' === typeof vc.validFrom && 'string' === typeof vc.validUntil && Date.parse(vc.validFrom) > Date.parse(vc.validUntil)) {
    violations.push({ rule: 'valid-range', message: 'validFrom must not be after validUntil' });
  }
  return violations;
}

export function checkVcdm11(vc: Json, options: ConformanceOptions = {}): ConformanceViolation[] {
  const violations: ConformanceViolation[] = [];
  checkCommon(vc, 'v1.1', options, violations);

  if (!('issuanceDate' in vc)) {
    violations.push({ rule: 'issuance-date', message: 'issuanceDate is required in VC 1.1' });
  } else {
    checkDate(violations, 'valid-date-format', 'issuanceDate', vc.issuanceDate);
  }
  if ('expirationDate' in vc) {
    checkDate(violations, 'valid-date-format', 'expirationDate', vc.expirationDate);
  }
  for (const modern of ['validFrom', 'validUntil']) {
    if (modern in vc) {
      violations.push({ rule: 'no-vc20-dates', message: `${modern} is not part of VC 1.1` });
    }
  }
  return violations;
}

export const checkForVersion = (version: VCVersion, vc: Json, options: ConformanceOptions = {}): ConformanceViolation[] => 'v2' === version ? checkVcdm2(vc, options) : checkVcdm11(vc, options);

export const rulesOf = (violations: ConformanceViolation[]): string[] => violations.map((v) => v.rule);
