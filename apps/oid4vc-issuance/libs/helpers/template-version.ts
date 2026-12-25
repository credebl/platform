import { BadRequestException } from '@nestjs/common';
import { CredentialFormat } from '@credebl/enum/enum';
import { ResponseMessages } from '@credebl/common/response-messages';
import { buildCredentialContext, DEFAULT_VC_VERSION, VCVersion } from '@credebl/common/vc';
import { MdocTemplate, SdJwtTemplate } from '../../interfaces/oid4vc-template.interfaces';

export function isJsonLdTemplateFormat(format: string | CredentialFormat | undefined): boolean {
  return CredentialFormat.JwtVcJsonLd === format || CredentialFormat.LdpVc === format;
}

/**
 * Returns the template with its VC version and the matching `@context` for JSON-LD formats.
 *
 * When `vcVersion` is not provided the template gets `fallbackVersion`: v1.1 for a new template and the
 * stored version when a template is updated, so existing clients keep receiving VC 1.1 credentials.
 */
export function applyTemplateVcVersion<T extends SdJwtTemplate | MdocTemplate>(
  format: string | CredentialFormat,
  template: T,
  fallbackVersion: VCVersion = DEFAULT_VC_VERSION
): T {
  const { vcVersion: requestedVersion, schemaUrl } = template as SdJwtTemplate;

  if (!isJsonLdTemplateFormat(format)) {
    if (requestedVersion) {
      throw new BadRequestException(ResponseMessages.oidcTemplate.error.vcVersionNotSupportedForFormat);
    }
    return template;
  }

  const vcVersion = requestedVersion ?? fallbackVersion;

  return {
    ...template,
    vcVersion,
    context: buildCredentialContext(undefined, vcVersion, schemaUrl)
  };
}
