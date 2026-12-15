# Security Policy

## Supported Versions

Security fixes are applied to the `main` branch and to the latest published
release. Older releases are not maintained.

| Version | Supported |
| ------- | --------- |
| latest  | ✅        |
| older   | ❌        |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report vulnerabilities privately using GitHub's
[private vulnerability reporting](https://github.com/credebl/platform/security/advisories/new)
on this repository. If that is unavailable, email the maintainers using the
contact address published on the [CREDEBL project page](https://github.com/credebl).

Include as much of the following as you can:

- affected version, branch, or commit;
- a description of the vulnerability and its impact;
- steps to reproduce, or a proof of concept;
- suggested remediation, if any.

## Response Timeline

- **Acknowledgement:** within **5 business days** of receipt.
- **Initial assessment and severity:** within **10 business days**.
- **Status updates:** at least every **10 business days** until resolution.
- **Fix target:** critical vulnerabilities within **30 days**, high within
  **60 days**, lower severity in a subsequent release. Timelines may vary with
  complexity, but we will communicate any change.

## Disclosure Policy

We ask reporters to keep details confidential until a fix is released and
users have had a reasonable opportunity to upgrade. We will credit reporters
in the advisory unless they prefer to remain anonymous.

## Scope

This policy covers the CREDEBL platform source code and its published container
images. Vulnerabilities in third-party dependencies should be reported to the
upstream project; please also let us know so we can update our pins.
