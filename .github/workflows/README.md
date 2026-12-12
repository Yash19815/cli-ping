# Workflows

**CI map:** tests/package, CodeQL, security scans, Scorecard, release, and Pages. The table below identifies triggers and purpose; workflow YAML is the executable source.

Every action is pinned to a full commit SHA, and Dependabot keeps the pins current. Tokens default to `contents: read`; jobs request more only where they need it.

| Workflow | Trigger | Purpose |
|---|---|---|
| `ci.yml` | push to main, PRs | Tests on Ubuntu/Windows/macOS × Node 20/22/24/26; coverage gate; tarball install check |
| `codeql.yml` | push, PRs, weekly | CodeQL `security-extended` for JavaScript |
| `security.yml` | push, PRs, weekly | Semgrep (pinned image) and Trivy filesystem scan (both fail on findings); informational Trivy scan of the pinned ntfy image |
| `scorecard.yml` | push to main, weekly | OpenSSF Scorecard, published to the public API (badge) |
| `release.yml` | `v*` tag push | Tests, then `npm publish --provenance` through npm trusted publishing (OIDC) in the protected `npm` environment, then a GitHub release |
| `pages.yml` | Relevant docs/site pushes and PRs; manual dispatch | Strict MkDocs build and generated-site validation; deploy only from `main` |
