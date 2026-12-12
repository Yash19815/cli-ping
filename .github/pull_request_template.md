
<!-- Keep the description short. Preserve the complete checklist and link supporting evidence. -->

## What and why

<!-- One topic per PR. Link the issue: Fixes #123 -->

## Checklist

- [ ] `npm test` passes, and `npm run coverage` stays at or above 90 % lines / 85 % branches
- [ ] Tests added or updated for behaviour changes (no weakened assertions)
- [ ] No new dependencies (runtime or dev)
- [ ] The hook runtime still imports only `node:` modules, exits 0 and writes nothing to stdout except `{}` with `--json-stdout`
- [ ] Nothing new is sent to the network outside `privacy: detailed`
- [ ] For agent changes: upstream docs linked in `docs/AGENT_COMPATIBILITY.md`
- [ ] `CHANGELOG.md` updated under *Unreleased*
