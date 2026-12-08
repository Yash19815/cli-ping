#!/usr/bin/env node
// Prints public adoption numbers for cli-ping from public, unauthenticated APIs
// (api.npmjs.org, api.github.com). The CLI itself collects nothing: this is the
// only way the maintainer sees usage, and it sees only what npm/GitHub publish.
// Usage: node scripts/adoption-metrics.mjs [--json]
const PKG = "cli-ping";
const REPO = "Yash19815/cli-ping";

async function getJson(url) {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "cli-ping-adoption-metrics", accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    return res.ok ? await res.json() : { error: `HTTP ${res.status}` };
  } catch (err) {
    return { error: err?.name || "network error" };
  }
}

const [week, month, repo, registry] = await Promise.all([
  getJson(`https://api.npmjs.org/downloads/point/last-week/${PKG}`),
  getJson(`https://api.npmjs.org/downloads/point/last-month/${PKG}`),
  getJson(`https://api.github.com/repos/${REPO}`),
  getJson(`https://registry.npmjs.org/${PKG}`),
]);

const pick = (o, k) => (o && !o.error && o[k] !== undefined ? o[k] : null);
const metrics = {
  collectedAt: new Date().toISOString(),
  npm: {
    latest: pick(registry["dist-tags"] || {}, "latest"),
    versions: registry.versions ? Object.keys(registry.versions).length : null,
    downloadsLastWeek: pick(week, "downloads"),
    downloadsLastMonth: pick(month, "downloads"),
  },
  github: {
    stars: pick(repo, "stargazers_count"),
    forks: pick(repo, "forks_count"),
    openIssues: pick(repo, "open_issues_count"), // includes PRs
    watchers: pick(repo, "subscribers_count"),
  },
  // npm download counts include CI and mirrors; they are not unique users.
  notes: ["npm downloads are not unique users", "null = not reported by the API"],
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(metrics, null, 2));
} else {
  console.log(`cli-ping public metrics (${metrics.collectedAt})`);
  for (const [group, values] of Object.entries({ npm: metrics.npm, github: metrics.github })) {
    for (const [k, v] of Object.entries(values)) console.log(`  ${group}.${k}: ${v ?? "n/a"}`);
  }
  console.log("  note: npm downloads include CI and mirrors; they are not unique users.");
}
