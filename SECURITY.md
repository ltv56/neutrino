# Security

## Report a vulnerability

Do not open a public issue. Use **Security > Report a vulnerability** on the GitHub page of this repository; only the maintainer can read the report.

Include the version or commit, the steps to reproduce, and what an attacker gains. If a file triggers it, attach a minimal one without private content.

Neutrino has one maintainer, so an answer can take some days.

## Supported versions

Neutrino is 0.x. Fixes go to `develop` and the next release; older releases are not patched.

## What matters most

Notes and papers stay on the machine, and PDFs are treated as untrusted. Reports in these areas are especially useful:

- a PDF, note or imported export that runs code, or reads or writes files outside the app's data
- another program or web page reading from the loopback PDF server
- API keys readable outside the system keychain
- data leaving the machine without a user action

For a flaw in a dependency, report it to that project first, and here if Neutrino is exposed to it.
