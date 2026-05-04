/**
 * Runs bench/runtime.tsx three times and aggregates median + min/max per task,
 * so the report can show realistic variance instead of a single noisy snapshot.
 */
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const RUNS = Number(process.env.RUNS ?? 3);

interface Row { name: string; opsPerSec: number | null; avgMs: number | null; p99Ms: number | null; samples: number }
interface Report {
  generatedAt: string;
  N: number;
  mountDefault: Row[];
  mountSlotted: Row[];
  updateDefault: Row[];
  updateSlotted: Row[];
}

const aggregated: Record<string, Record<string, number[]>> = {
  mountDefault: {},
  mountSlotted: {},
  updateDefault: {},
  updateSlotted: {},
};

let lastReport: Report | null = null;

for (let i = 0; i < RUNS; i++) {
  console.log(`\n--- run ${i + 1}/${RUNS} ---`);
  const r = spawnSync('bun', ['run', resolve(root, 'bench/runtime.tsx')], {
    cwd: root,
    stdio: 'inherit',
  });
  if (r.status !== 0) throw new Error(`runtime.tsx exited ${r.status}`);

  const report: Report = JSON.parse(
    await readFile(resolve(root, 'results/runtime.json'), 'utf8'),
  );
  lastReport = report;

  for (const suite of ['mountDefault', 'mountSlotted', 'updateDefault', 'updateSlotted'] as const) {
    for (const row of report[suite]) {
      if (row.opsPerSec == null) continue;
      aggregated[suite][row.name] ??= [];
      aggregated[suite][row.name].push(row.opsPerSec);
    }
  }
}

if (!lastReport) throw new Error('no runs');

function median(arr: number[]) {
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

const out: Record<string, Row[]> = {};
for (const suite of Object.keys(aggregated)) {
  out[suite] = Object.entries(aggregated[suite]).map(([name, values]) => ({
    name,
    opsPerSec: median(values),
    opsPerSecMin: Math.min(...values),
    opsPerSecMax: Math.max(...values),
    runs: values.length,
  }) as Row & { opsPerSecMin: number; opsPerSecMax: number; runs: number });
}

await writeFile(
  resolve(root, 'results/runtime-multi.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), runs: RUNS, N: lastReport.N, ...out }, null, 2),
);
console.log(`\nWrote results/runtime-multi.json (${RUNS} runs aggregated)`);
