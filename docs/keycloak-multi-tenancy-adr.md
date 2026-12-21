ADR: Keycloak Multi-Tenancy Model

Status: Proposed \_\_ pending maintainer review
Related issue:#1881
Related roadmap:#1892

1. Context

CREDEBL needs a Keycloak multi-tenancy model that supports multiple organisations while maintaining appropriate security, administration, and user access boundaries.

The current implementation appears to use a shared Keycloak realm with a separate client for each organisation.

During the code investigation, the following points were observed:

- The realm name is read from "KEYCLOAK_REALM".
- Organisation-specific clients are created using the organisation ID as the client ID.
- The organisation name is used as the client name.
- The client configuration includes an "orgId" attribute.
- Organisation-specific roles are created and assigned to users.
- User, organisation, and role associations are also stored in the application database.

The inspected code uses Keycloak Admin REST API endpoints for realm clients and role management.

No usage of the Keycloak Organizations API was identified in the inspected code paths. Further verification may be required.

2. Decision Drivers

The multi-tenancy model should be evaluated using these criteria:

- Tenant isolation and security.
- Administration and permission management.
- SSO onboarding and integration.
- Migration cost for existing organisations.
- Impact on Studio, Mobile SDK, and Agent Controller.
- Operational complexity and scalability.

3. Options Considered

Option 1: One Realm with a Separate Client per Organisation

Under this approach, all organisations share one Keycloak realm, while each organisation has its own client.

Advantages:

- Closely matches the existing implementation.
- Lower migration effort.
- Existing client and role management logic may be reusable.
- Centralised realm administration.

Disadvantages:

- Tenant isolation depends heavily on correct client, role, and application-level permission checks.
- A shared realm requires careful administration and configuration.
- SSO configuration may become complex as the number of organisations grows.

Option 2: Keycloak Organizations

Under this approach, Keycloak's Organizations feature would be used to represent organisations within a realm.

Advantages:

- Provides a dedicated organisation concept in Keycloak.
- May simplify organisation membership and identity federation.
- Could provide a clearer foundation for organisation-based SSO.

Disadvantages:

- Requires compatibility checks with the project's Keycloak version.
- Existing organisation, client, and role management logic may need changes.
- Migration and integration effort must be assessed.
- Impact on Studio, Mobile SDK, and Agent Controller needs investigation.

Option 3: Separate Realm per Organisation

Under this approach, every organisation would have its own Keycloak realm.

Advantages:

- Stronger separation of realm-level configuration and identity management.
- Independent realm settings and identity providers.
- Organisation-specific administration.

Disadvantages:

- Higher operational and maintenance complexity.
- More difficult centralised management.
- Existing users and clients may require migration.
- SSO and application integration may become more complicated.

4. Preliminary Comparison

Criteria| Shared Realm + Client per Org| Keycloak Organizations| Realm per Tenant
Isolation| Depends on client and application permissions| Requires feature and permission validation| Stronger realm-level separation
Administration| Centralised| Organisation-aware capabilities| Separate realm administration
SSO onboarding| Requires configuration per organisation| Potentially suitable| Requires per-realm configuration
Migration cost| Lower| Medium to high| High
Application impact| Lower initially| Requires integration changes| Significant integration changes

5. Preliminary Recommendation

The existing shared-realm and client-per-organisation model should be retained as the baseline option for evaluation because it is already present in the inspected code and may reduce migration effort.

However, this is a preliminary recommendation, not a final architecture decision.

Keycloak Organizations should be evaluated against the project's Keycloak version and SSO requirements before choosing the long-term direction.

A separate realm per organisation should only be selected if stronger realm-level isolation is a confirmed requirement that justifies its additional operational and migration costs.

6. Open Questions

The following questions require maintainer feedback:

1. Is the current shared-realm and client-per-organisation model sufficient for future SSO requirements?
2. Should Keycloak Organizations replace or complement the current model?
3. What level of tenant isolation is required?
4. How should organisation administrators manage users and roles?
5. What migration strategy should be used for existing organisations?
6. What changes would be required in Studio, Mobile SDK, and Agent Controller?

7. Next Steps

- Validate the current architecture with maintainers.
- Confirm the supported Keycloak version and Organizations feature availability.
- Evaluate the impact on SSO and existing application clients.
- Agree on the preferred model before starting implementation.
- Update this ADR based on maintainer feedback.
