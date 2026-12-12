# Maintainer setup (one-time, manual)

| Task | Location |
|---|---|
| Review repository settings | GitHub security, rulesets and Actions settings |
| Configure publishing | Protected `npm` environment and npm trusted publisher |
| Prepare releases | [Release checklist](RELEASE_CHECKLIST.md) |

**Recorded update:** trusted publishing was exercised successfully on December 11, 2026; earlier "not yet published" statements below are historical. Owner-only settings remain manual.

<details markdown="1">
<summary>Original background, scope, and supporting context</summary>

> **Status 2026-12-10 (verified read-only with `gh api`).**
>
> Done:
> - Dependabot alerts and security updates, secret scanning, push protection and private vulnerability reporting are enabled.
> - The `npm` environment requires reviewer Yash19815 and deploys only from `v*.*.*` tags.
> - The "Protect main" ruleset is active (deletion, non-fast-forward, pull request).
> - Default workflow token: `read`.
>
> Still recommended (owner decision):
> - turn off "allow administrators to bypass" on `npm`;
> - add the CI checks as required status checks;
> - add a tag ruleset for `v*`;
> - enable "require actions pinned to a full-length commit SHA" and an allow-list.
>
> The trusted publisher was configured on npmjs.com, but it has not yet published.

These settings need the repository owner's account. They are recommendations: none of them is enabled automatically, so none of them can lock you out unexpectedly.

</details>

## Already configured (2026-12-08, via `gh`)

- The repository description, homepage and topics.
- GitHub Discussions, enabled.
- Private vulnerability reporting, enabled (Security → Advisories).
- Labels: `bug`, `enhancement`, `triage`, `compatibility`, `security`, `privacy`, `documentation`, `good first issue`, `help wanted`, `dependencies`.

## npm trusted publishing (required before the first 2.x release)

<details markdown="1">
<summary>Full explanation and supporting context</summary>

1. Go to npmjs.com → package **cli-ping** → *Settings* → *Trusted publishing* → *GitHub Actions*.
   - Organization or user: `Yash19815`
   - Repository: `cli-ping`
   - Workflow filename: `release.yml`
   - Environment: `npm`
2. In GitHub, open *Settings → Environments → New environment* and create **`npm`**. Then:
   - Add yourself under *Required reviewers*, so that every publish waits for your approval.
   - Under *Deployment branches and tags*, select *Selected branches and tags* and add the tag rule `v*.*.*`.
3. Once a trusted-publishing release has succeeded, set *Publishing access* in the npm package settings to **Require two-factor authentication and disallow tokens**, and revoke any old automation tokens. After that, `update-package.ps1`, which publishes from a local machine with your npm login, no longer works. Delete it at that point; the release workflow replaces it.

4. Before tagging, verify the setup without publishing anything:
   - `gh api repos/Yash19815/cli-ping/environments/npm --jq '.protection_rules[].type'` lists `required_reviewers` and `branch_policy`.
   - The npm trusted-publisher entry names exactly `release.yml` and environment `npm`.
   - npm's documented requirements (checked 2026-12-09 at <https://docs.npmjs.com/trusted-publishers/>): npm CLI ≥ 11.5.1 and Node ≥ 22.14.0 (the workflow uses Node 24 and checks the npm version), `id-token: write`, a GitHub-hosted runner, and `repository.url` in `package.json` matching this repository. Provenance is generated automatically.

No npm token is stored in GitHub, and none should be.

</details>

## Branch protection for `main` (recommended)

Use *Settings → Rules → Rulesets → New branch ruleset*, with target `main`:

| Rule | Recommendation | Why |
|---|---|---|
| Restrict deletions | ✓ | Prevents losing `main` by accident |
| Block force pushes | ✓ | Keeps history and signed provenance intact |
| Require a pull request before merging | ✓, with **0** required approvals while the project has one maintainer | Every change goes through CI without blocking you |
| Require status checks to pass | ✓ `Node 22 on ubuntu-latest`, `Node 22 on windows-latest`, `Node 22 on macos-latest`, `Coverage …`, `Package and install from tarball (ubuntu-latest)`, `analyze` | Protects the platforms you cannot test locally |
| Require linear history | optional | Matches the squash-merge workflow |
| Bypass list | add yourself (*Repository admin*) | So you can never be locked out |

Create the ruleset only after the workflows have run once on `main`, so that the check names exist and can be selected.

## Social preview

Export `assets/social-preview.svg` to PNG (1280×640). For example, open it in a browser and take a screenshot, or run `npx @resvg/resvg-js-cli` on a machine where you accept that tool. Upload the PNG under *Settings → General → Social preview*. GitHub's API does not support uploading it.

## Optional

- Under *Settings → Code security*, enable Dependabot alerts and security updates, and secret scanning with push protection. All are free for public repositories.
- Under *Settings → Actions → General*, select *Require approval for first-time contributors* (this is the default for public repositories).
