#!/usr/bin/env node
/**
 * Proves the test suite catches real defects: plants one bug at a time in a THROWAWAY COPY of the project, runs
 * Vitest there, and fails if the suite still passes. The working tree is never modified.
 *
 *   npm run test:regressions            all defects
 *   npm run test:regressions -- --list  what gets planted
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DEFECTS = [
  { name: 'Refund cap off by one: an amount exactly at the cap is no longer refunded', file: 'src/lib/policy/engine.ts',
    find: 'comparableCents <= capCents : comparableCents < capCents', replace: 'comparableCents < capCents : comparableCents < capCents' },
  { name: 'PayPal-Request-Id ignored: a retried request refunds twice', file: 'src/lib/paypal/simulated.ts',
    find: 'if (prev) return { ...prev, replayed: true, call };', replace: '' },
  { name: 'Release gate: a failed financial invariant no longer blocks', file: 'src/lib/analysis/release.ts',
    find: 'if (critical.length || invariantFailures.length) {', replace: 'if (critical.length) {' },
  { name: 'A human can approve a BLOCKed release', file: 'src/lib/pipeline.ts',
    find: "if (a.decision === 'approve' && verdict === 'BLOCK')", replace: "if (a.decision === 'approve' && verdict === 'NEVER')" },
  { name: 'Production PayPal host accepted', file: 'src/lib/paypal/live.ts',
    find: "new Set(['api-m.sandbox.paypal.com',", replace: "new Set(['api-m.paypal.com', 'api-m.sandbox.paypal.com'," },
  { name: 'One session can read another session’s data', file: 'src/lib/security/guard.ts',
    find: 'if (session.sid !== owner) throw new ForbiddenError();', replace: '' },
  { name: 'Cross-origin (CSRF) requests accepted', file: 'src/lib/security/guard.ts',
    find: 'if (!host || originHost !== host) throw', replace: 'if (!host) throw' },
  { name: 'Webhook marked PROCESSED although the canonical fetch failed (event lost)', file: 'src/lib/paypal/webhooks.ts',
    find: 'if (!canonical.ok) return await fail(', replace: "if (!canonical.ok) { await state.completeEvent(event.id); return { ...base, reason: 'skipped' }; } if (!canonical.ok) return await fail(" },
  { name: 'Payer details no longer stripped from stored evidence', file: 'src/lib/security/sanitize.ts',
    find: "    'payer',\n", replace: '' },
  { name: 'Live stage lease ignored: two workers run the same stage', file: 'src/lib/runner/stages.ts',
    find: 'if (lease > clock.now()) throw', replace: 'if (lease < 0) throw' },
];

if (process.argv.includes('--list')) {
  DEFECTS.forEach((d, i) => console.log(`${i + 1}. ${d.name}  (${d.file})`));
  process.exit(0);
}

const root = path.resolve(import.meta.dirname, '..');
const work = mkdtempSync(path.join(tmpdir(), 'policytwin-regressions-'));
const problems = [];
try {
  for (const f of ['src', 'tests', 'db', 'scripts', 'samples', 'docs', 'package.json', 'tsconfig.json', 'vitest.config.mts', 'render.yaml', '.env.example']) {
    cpSync(path.join(root, f), path.join(work, f), { recursive: true });
  }
  symlinkSync(path.join(root, 'node_modules'), path.join(work, 'node_modules'), 'junction');

  const vitest = () => {
    const out = path.join(work, 'result.json');
    rmSync(out, { force: true });
    // TEST_DATABASE_URL is dropped on purpose: this check must give the same answer with or without PostgreSQL.
    const env = { ...process.env, TEST_DATABASE_URL: '' };
    const r = spawnSync(process.execPath, [path.join(root, 'node_modules/vitest/vitest.mjs'), 'run', '--reporter=json', `--outputFile=${out}`], { cwd: work, env, encoding: 'utf8', timeout: 300_000 });
    let failed = [];
    try {
      failed = JSON.parse(readFileSync(out, 'utf8')).testResults.flatMap((t) => t.assertionResults.filter((a) => a.status === 'failed').map((a) => `${path.basename(t.name)} › ${a.fullName.trim()}`));
    } catch {
      /* no report: reported below */
    }
    return { status: r.status, failed, log: `${r.stdout}\n${r.stderr}` };
  };

  const baseline = vitest();
  if (baseline.status !== 0) throw new Error(`the suite fails before any defect is planted:\n${baseline.failed.join('\n') || baseline.log.slice(-2000)}`);

  for (const d of DEFECTS) {
    const file = path.join(work, d.file);
    const original = readFileSync(file, 'utf8');
    if (original.split(d.find).length !== 2) {
      problems.push(`STALE   ${d.name}: the text to replace no longer appears exactly once in ${d.file}`);
      console.log(problems.at(-1));
      continue;
    }
    writeFileSync(file, original.replace(d.find, () => d.replace));
    const r = vitest();
    writeFileSync(file, original);
    // Only a named failing test counts: a crash or syntax error must not pass as "caught".
    if (r.failed.length === 0) {
      problems.push(`MISSED  ${d.name} (${d.file})`);
      console.log(problems.at(-1));
    } else {
      console.log(`CAUGHT  ${d.name}\n        ${r.failed.length} failing, e.g. ${r.failed[0]}`);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${DEFECTS.length - problems.length}/${DEFECTS.length} planted defects caught`);
process.exit(problems.length ? 1 : 0);
