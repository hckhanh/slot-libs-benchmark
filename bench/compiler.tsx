/**
 * React Compiler benchmark: stable-props re-render.
 *
 * Each scenario file exports a <BenchApp tick count /> that renders `count` buttons whose props
 * don't depend on `tick`. We mount once, then re-render with a changing `tick`. A smart memoizer
 * (React Compiler) should reuse the cached element array and let React's reconciler skip the
 * stable buttons entirely.
 *
 * For each library we compare:
 *   - uncompiled BenchApp + uncompiled Button  (baseline)
 *   - compiled   BenchApp + compiled   Button  (everything compiled)
 *
 * We also keep the existing N=200 in line with bench/runtime.tsx so numbers are comparable.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
GlobalRegistrator.register();
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Bench } from 'tinybench';
import { writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

import * as PlainSrc      from '../src/scenarios/plain-button';
import * as ManualSrc     from '../src/scenarios/manual-clone';
import * as RadixSrc      from '../src/scenarios/radix-slot';
import * as BaseUISrc     from '../src/scenarios/base-ui-render';
import * as AriakitSrc    from '../src/scenarios/ariakit-role';
import * as CustomSrc     from '../src/scenarios/custom-slot';

import * as PlainComp     from '../src/scenarios/compiled/plain-button';
import * as ManualComp    from '../src/scenarios/compiled/manual-clone';
import * as RadixComp     from '../src/scenarios/compiled/radix-slot';
import * as BaseUIComp    from '../src/scenarios/compiled/base-ui-render';
import * as AriakitComp   from '../src/scenarios/compiled/ariakit-role';
import * as CustomComp    from '../src/scenarios/compiled/custom-slot';

interface Pair {
  name: string;
  uncompiled: React.FC<{ tick: number; count: number }>;
  compiled: React.FC<{ tick: number; count: number }>;
}

const pairs: Pair[] = [
  { name: 'plain-button',   uncompiled: PlainSrc.BenchApp,    compiled: PlainComp.BenchApp   },
  { name: 'manual-clone',   uncompiled: ManualSrc.BenchApp,   compiled: ManualComp.BenchApp  },
  { name: 'radix-slot',     uncompiled: RadixSrc.BenchApp,    compiled: RadixComp.BenchApp   },
  { name: 'base-ui-render', uncompiled: BaseUISrc.BenchApp,   compiled: BaseUIComp.BenchApp  },
  { name: 'ariakit-role',   uncompiled: AriakitSrc.BenchApp,  compiled: AriakitComp.BenchApp },
  { name: 'custom-slot',    uncompiled: CustomSrc.BenchApp,   compiled: CustomComp.BenchApp  },
];

const N = Number(process.env.N ?? 200);
const TIME_MS = Number(process.env.TIME_MS ?? 1500);
const WARMUP_MS = Number(process.env.WARMUP_MS ?? 250);

interface Harness {
  container: HTMLElement;
  reactRoot: Root;
}

function makeHarness(): Harness {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const reactRoot = createRoot(container);
  return { container, reactRoot };
}

function disposeHarness(h: Harness) {
  act(() => h.reactRoot.unmount());
  h.container.remove();
}

function makeRerenderTask(Comp: React.FC<{ tick: number; count: number }>) {
  let h: Harness;
  let tick = 0;
  return {
    fn: () => {
      tick++;
      act(() => {
        h.reactRoot.render(<Comp tick={tick} count={N} />);
      });
    },
    // Mount ONCE per task, not per iteration. The bench measures pure re-render cost; the cold
    // mount happens once in beforeAll. This is what we actually want to compare across libraries
    // (re-render throughput when only `tick` changes).
    beforeAll: () => {
      h = makeHarness();
      tick = 0;
      act(() => {
        h.reactRoot.render(<Comp tick={tick} count={N} />);
      });
    },
    afterAll: () => {
      disposeHarness(h);
    },
  };
}

const bench = new Bench({ time: TIME_MS, warmupTime: WARMUP_MS });

for (const p of pairs) {
  const u = makeRerenderTask(p.uncompiled);
  bench.add(`${p.name} — uncompiled`, u.fn, { beforeAll: u.beforeAll, afterAll: u.afterAll });
  const c = makeRerenderTask(p.compiled);
  bench.add(`${p.name} — compiled`,   c.fn, { beforeAll: c.beforeAll, afterAll: c.afterAll });
}

bench.addEventListener('cycle', (e: { task?: { name: string; result?: { state: string } } } & Event) => {
  if (e.task) console.log(`  cycle: ${e.task.name} → ${e.task.result?.state ?? 'n/a'}`);
});
console.log('starting bench...');
const _t0 = performance.now();
await bench.run();
console.log(`bench done in ${(performance.now() - _t0).toFixed(0)}ms`);

console.log(`\n=== React Compiler — re-render with stable child props (${N} stable buttons + 1 dynamic) ===\n`);

interface Row {
  name: string;
  state: string | undefined;
  opsPerSec: number | null;
  avgMs: number | null;
  p99Ms: number | null;
  samples: number;
}

const rows: Row[] = bench.tasks.map((t) => {
  const r = t.result;
  const completed = r && 'latency' in r;
  return {
    name: t.name,
    state: r?.state ?? undefined,
    opsPerSec: completed ? r.throughput.mean : null,
    avgMs: completed ? r.latency.mean : null,
    p99Ms: completed ? r.latency.p99 : null,
    samples: completed ? r.latency.samplesCount : 0,
  };
});

console.table(
  rows.map((r) => ({
    name: r.name,
    state: r.state,
    'ops/sec': r.opsPerSec ? Math.round(r.opsPerSec) : '—',
    'avg ms': r.avgMs ? r.avgMs.toFixed(3) : '—',
    'p99 ms': r.p99Ms ? r.p99Ms.toFixed(3) : '—',
    samples: r.samples,
  })),
);

// Compute speedup uncompiled → compiled per library.
console.log('\nCompiler speedup (compiled ops/sec ÷ uncompiled ops/sec):\n');
const speedups: { name: string; speedup: number | null }[] = [];
for (const p of pairs) {
  const u = rows.find((r) => r.name === `${p.name} — uncompiled`);
  const c = rows.find((r) => r.name === `${p.name} — compiled`);
  const speedup = u?.opsPerSec && c?.opsPerSec ? c.opsPerSec / u.opsPerSec : null;
  speedups.push({ name: p.name, speedup });
  console.log(`  ${p.name.padEnd(18)}  ${speedup ? speedup.toFixed(2) + 'x' : '—'}`);
}

await writeFile(
  resolve(root, 'results/compiler.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      N,
      rows,
      speedups,
    },
    null,
    2,
  ),
);
console.log('\nWrote results/compiler.json');

await GlobalRegistrator.unregister();
