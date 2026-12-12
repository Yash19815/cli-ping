# Security policy

**Report privately:** [GitHub vulnerability reporting](https://github.com/Yash19815/cli-ping/security/advisories/new). Include version, OS, agent, and reproduction steps. Never post credentials or security reports publicly.

## Supported versions

| Version | Supported |
|---|---|
| 2.x | ✓ |
| 1.x | ✗ Please upgrade. 1.x sends message excerpts by default and has the Docker issues listed in [docs/AUDIT.md](docs/AUDIT.md). |

## Reporting a vulnerability

Please **do not open a public issue.** Report privately through GitHub: **[Security → Report a vulnerability](https://github.com/Yash19815/cli-ping/security/advisories/new)**.

Include the version, OS, the agent involved and the steps to reproduce. You can expect an acknowledgement within 7 days. This is a single-maintainer project, so response times are best effort. Please give us a reasonable time to release a fix before you disclose publicly. We will credit you in the advisory unless you prefer otherwise.

## Scope

cli-ping runs on developer machines with the user's permissions. The following are in scope:

- Anything that sends prompts, code, credentials or message text to the network without the user choosing `privacy: detailed`.
- Leaks of the ntfy topic or token through output, logs, diagnostics or exports, other than the explicit `--export --include-secrets`.
- Corrupting or overwriting agent configuration that cli-ping should leave untouched, including after a crash or interrupted setup.
- Command injection through hook commands, config values or payloads.
- Docker setup that installs or starts anything without consent, removes containers cli-ping did not create, or exposes the server more widely than the user chose.
- A hook that can make the parent agent fail or hang beyond the documented time budget.

The following are out of scope:

- The security of ntfy.sh or of your own ntfy server.
- The fact that anyone who knows a public ntfy.sh topic can read it. This is how ntfy works and is documented in [docs/PRIVACY.md](docs/PRIVACY.md).
- Secrets that the best-effort redactor misses in `detailed` mode, unless the format is common and an easy pattern would catch it. Those reports are welcome as regular issues.

## Hardening already in place

- No runtime or development npm dependencies. Releases are published from GitHub Actions with npm provenance.
- CI actions are pinned by commit SHA and run with least-privilege tokens. CodeQL, Semgrep, Trivy and OpenSSF Scorecard run in CI.
- Config files are written atomically and with owner-only permissions. The token is sent only to the configured server origin, and redirects are refused.
