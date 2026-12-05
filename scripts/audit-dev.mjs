// The development tools' audit (CI, "Dependency audit"): npm audit's high and critical advisories
// fail it, except the few ALLOWED lists, each with its reason, until a fixed release exists. The
// API and its doc blocks are in audit-dev.d.mts. Plain Node with no dependencies (the audit job
// installs nothing). Usage: node scripts/audit-dev.mjs
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Advisories the check lets through, by GHSA id: { id, package, added (YYYY-MM-DD), why }, the why
// saying what uses the package and why the advisory doesn't reach the site (audit-dev.d.mts).
// Remove an entry once a fixed release is in the lockfile, or the advisory no longer lists the
// version in use: the check warns when an allowed advisory no longer shows up. (picomatch's
// GHSA-fc5q-39xc-vjpf, allowed 2026-11-17, stopped showing up for 4.0.7.)
export const ALLOWED = [
  {
    id: 'GHSA-ghv9-86vm-4v8m',
    package: 'cross-spawn',
    added: '2026-12-01',
    why:
      'Only ESLint uses it (7.0.6), in its --init, --mcp, --inspect-config and --env-info commands; npm run ' +
      'lint (eslint .) and CI run none of them, and nothing of it ships. The fixed 7.1.2 was published ' +
      '2026-11-29: it goes into the lockfile once it is two weeks old (2026-12-13), and this entry goes.',
  },
  {
    id: 'GHSA-m6qr-m48x-3xhh',
    package: 'cross-spawn',
    added: '2026-12-04',
    why:
      'Windows argument injection, in the same ESLint-only cross-spawn (7.0.6) as GHSA-ghv9-86vm-4v8m: only ' +
      "ESLint's --init, --mcp, --inspect-config and --env-info commands spawn with it, which npm run lint and " +
      'CI never run, and nothing of it ships. Fixed from 7.1.0 (2026-11-28), so by the same 7.1.2 that goes ' +
      'into the lockfile on 2026-12-13, when this entry goes too.',
  },
  {
    id: 'GHSA-w3gc-668g-rf8f',
    package: 'cross-spawn',
    added: '2026-12-04',
    why:
      'Windows command injection, in the same ESLint-only cross-spawn (7.0.6) as GHSA-ghv9-86vm-4v8m: only ' +
      "ESLint's --init, --mcp, --inspect-config and --env-info commands spawn with it, which npm run lint and " +
      'CI never run, and nothing of it ships. Fixed from 7.1.1 (2026-11-28), so by the same 7.1.2 that goes ' +
      'into the lockfile on 2026-12-13, when this entry goes too.',
  },
];

// the severities that fail the check
const FAILING = new Set(['high', 'critical']);

/** @return An advisory's GHSA id, read from its URL ("https://github.com/advisories/GHSA-..."). */
function ghsaOf(url) {
  const m = /GHSA(-[23456789cfghjmpqrvwx]{4}){3}/.exec(url ?? '');
  return m ? m[0] : null;
}

/**
 * Sort an npm audit report's high and critical advisories into those that fail the check and the
 * allowed ones.
 *
 * @param report The parsed `npm audit --json` output (npm 7 or later).
 * @param allowed The advisories let through (ALLOWED).
 * @return The failing advisories, the allowed ones found, and the allowed ids not found (stale).
 */
export function sortAdvisories(report, allowed = ALLOWED) {
  const ids = new Set(allowed.map((a) => a.id));
  const seen = new Map();
  for (const vulnerability of Object.values(report?.vulnerabilities ?? {})) {
    for (const via of vulnerability.via ?? []) {
      // a string names another vulnerable package; its own entry carries the advisory
      if (typeof via !== 'object' || !FAILING.has(via.severity)) continue;
      const id = ghsaOf(via.url) ?? `${via.source}`;
      seen.set(id, { id, name: via.name, title: via.title, severity: via.severity, url: via.url });
    }
  }
  const found = [...seen.values()];
  return {
    failing: found.filter((a) => !ids.has(a.id)),
    allowed: found.filter((a) => ids.has(a.id)),
    stale: [...ids].filter((id) => !seen.has(id)),
  };
}

/** The command line: runs npm audit and fails on any high or critical advisory not allowed. */
function main() {
  let out;
  try {
    out = execFileSync('npm', ['audit', '--json'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      shell: process.platform === 'win32',
    });
  } catch (e) {
    out = e.stdout; // npm audit exits 1 whenever it finds anything
  }
  const report = JSON.parse(out);
  if (report.error) throw new Error(`npm audit failed: ${report.error.summary ?? JSON.stringify(report.error)}`);
  const { failing, allowed, stale } = sortAdvisories(report);
  const gh = !!process.env.GITHUB_ACTIONS;
  for (const a of allowed)
    console.log(`Allowed: ${a.id} (${a.name}, ${a.severity}): ${ALLOWED.find((x) => x.id === a.id).why}`);
  for (const id of stale)
    console.log(
      `${gh ? '::warning::' : 'Warning: '}${id} no longer shows up: remove it from ALLOWED in scripts/audit-dev.mjs.`,
    );
  for (const a of failing) console.error(`${gh ? '::error::' : ''}${a.severity}: ${a.name}: ${a.title} (${a.url})`);
  if (failing.length) process.exit(1);
  console.log('No high or critical advisory in the development tools that is not allowed.');
}

// run as a script, not when a test imports it
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`${process.env.GITHUB_ACTIONS ? '::error::' : ''}${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
