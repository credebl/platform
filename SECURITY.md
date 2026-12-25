# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue, pull request or discussion for a security problem.

Report it privately with GitHub's
[private vulnerability reporting](https://github.com/credebl/platform/security/advisories/new).

Include as much of this as you can:

- the affected version, branch or commit;
- what an attacker can do, and what they need first;
- steps to reproduce, or a proof of concept;
- a suggested fix, if you have one.

Test only against your own deployment, with your own data.

## What to expect

| Step | Target |
| --- | --- |
| We acknowledge your report | within 5 business days |
| We confirm it and rate its severity | within 10 business days |
| We update you | at least every 10 business days until it is resolved |
| Fix for a critical issue | within 30 days |
| Fix for a high issue | within 60 days |
| Fix for a lower severity issue | in a later release |

A complex issue can take longer. If it does, we tell you.

## How we disclose

1. We fix the issue in a temporary private fork.
2. We release a fixed version.
3. We publish a [GitHub security advisory](https://github.com/credebl/platform/security/advisories) with the
   affected versions, the fixed version, and any steps operators need to take.

Please keep the details private until the advisory is published. We credit reporters unless they ask us not to.

## Supported versions

Security fixes go to `main` and to the latest stable release. Older releases are not maintained, so upgrade to get
fixes.

## For operators

- Watch this repository (**Watch → Custom → Releases and Security alerts**) to hear about fixes.
- Read the upgrade notes of each release before you upgrade.

## Automated security checks

These run on the repository:

- CodeQL code scanning
- [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/credebl/platform), weekly
- Dependabot dependency updates
- Snyk and SonarCloud checks on pull requests

They are not a substitute for an independent security audit.

## Scope

This policy covers the source code in this repository and the container images built from it. Report a problem in a
third-party dependency to that project, and tell us too so we can update it.
