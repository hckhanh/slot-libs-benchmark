/**
 * Runtime perf benchmark for slot libraries.
 * Measures: mount (default tag), mount-asChild (slotted), re-render (props change).
 *
 * happy-dom registers a DOM globally so React's renderer has a real document to commit to.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
GlobalRegistrator.register();

// Silence React's act() warning — we want act() so updates flush synchronously,
// but tinybench is not Jest so we have to opt into the act environment manually.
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

import { Button as PlainButton } from '../src/implementations/plain-button';
import { Button as ManualButton } from '../src/implementations/manual-clone';
import { Button as RadixButton } from '../src/implementations/radix-slot';
import { Button as BaseUIButton } from '../src/implementations/base-ui-render';
import { Button as AriakitButton } from '../src/implementations/ariakit-role';
import { Button as CustomButton } from '../src/implementations/custom-slot';

const N = 200; // number of buttons rendered per iteration

interface Variant {
  name: string;
  // default-tag tree: just <Button>label</Button> repeated
  Default: React.FC<{ count: number; tick: number }>;
  // slotted tree: each <Button> renders as an <a>
  Slotted: React.FC<{ count: number; tick: number }>;
}

const PlainDefault: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <PlainButton key={i} data-tick={tick} onClick={() => {}}>
        item-{i}
      </PlainButton>
    ))}
  </>
);

const ManualDefault: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <ManualButton key={i} data-tick={tick} onClick={() => {}}>
        item-{i}
      </ManualButton>
    ))}
  </>
);

const ManualSlotted: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <ManualButton asChild key={i} data-tick={tick} onClick={() => {}}>
        <a href={`#${i}`} className="link">item-{i}</a>
      </ManualButton>
    ))}
  </>
);

const RadixDefault: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <RadixButton key={i} data-tick={tick} onClick={() => {}}>
        item-{i}
      </RadixButton>
    ))}
  </>
);

const RadixSlotted: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <RadixButton asChild key={i} data-tick={tick} onClick={() => {}}>
        <a href={`#${i}`} className="link">item-{i}</a>
      </RadixButton>
    ))}
  </>
);

const BaseUIDefault: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <BaseUIButton key={i} data-tick={tick} onClick={() => {}}>
        item-{i}
      </BaseUIButton>
    ))}
  </>
);

const BaseUISlotted: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <BaseUIButton key={i} render={<a href={`#${i}`} className="link" />} data-tick={tick} onClick={() => {}}>
        item-{i}
      </BaseUIButton>
    ))}
  </>
);

const AriakitDefault: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <AriakitButton key={i} data-tick={tick} onClick={() => {}}>
        item-{i}
      </AriakitButton>
    ))}
  </>
);

const AriakitSlotted: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <AriakitButton key={i} render={<a href={`#${i}`} className="link" />} data-tick={tick} onClick={() => {}}>
        item-{i}
      </AriakitButton>
    ))}
  </>
);

const CustomDefault: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <CustomButton key={i} data-tick={tick} onClick={() => {}}>
        item-{i}
      </CustomButton>
    ))}
  </>
);

const CustomSlotted: React.FC<{ count: number; tick: number }> = ({ count, tick }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <CustomButton key={i} render={<a href={`#${i}`} className="link" />} data-tick={tick} onClick={() => {}}>
        item-{i}
      </CustomButton>
    ))}
  </>
);

const variants: Variant[] = [
  { name: 'plain-button',   Default: PlainDefault,   Slotted: PlainDefault   /* no slot — same as default */ },
  { name: 'manual-clone',   Default: ManualDefault,  Slotted: ManualSlotted  },
  { name: 'radix-slot',     Default: RadixDefault,   Slotted: RadixSlotted   },
  { name: 'base-ui-render', Default: BaseUIDefault,  Slotted: BaseUISlotted  },
  { name: 'ariakit-role',   Default: AriakitDefault, Slotted: AriakitSlotted },
  { name: 'custom-slot',    Default: CustomDefault,  Slotted: CustomSlotted  },
];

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

type Mode = 'Default' | 'Slotted';

function makeMountTask(variant: Variant, mode: Mode) {
  const Comp = variant[mode];
  return () => {
    const h = makeHarness();
    act(() => {
      h.reactRoot.render(<Comp count={N} tick={0} />);
    });
    disposeHarness(h);
  };
}

function makeUpdateTask(variant: Variant, mode: Mode) {
  const Comp = variant[mode];
  // Bench `fn` is called per iteration; we use beforeEach/afterEach to set up & tear down a mounted root.
  let h: Harness;
  let tick = 0;
  return {
    fn: () => {
      tick++;
      act(() => {
        h.reactRoot.render(<Comp count={N} tick={tick} />);
      });
    },
    beforeEach: () => {
      h = makeHarness();
      act(() => {
        h.reactRoot.render(<Comp count={N} tick={0} />);
      });
    },
    afterEach: () => {
      disposeHarness(h);
    },
  };
}

async function runSuite(label: string, register: (b: Bench) => void) {
  const bench = new Bench({ time: 1500, warmupTime: 250 });
  register(bench);
  await bench.run();
  console.log(`\n=== ${label} (${N} buttons per render) ===\n`);
  console.table(
    bench.tasks.map((t) => {
      const r = t.result;
      const completed = r && 'latency' in r;
      return {
        name: t.name,
        state: r?.state ?? '—',
        'ops/sec': completed ? Math.round(r.throughput.mean) : '—',
        'avg ms': completed ? r.latency.mean.toFixed(3) : '—',
        'p99 ms': completed ? r.latency.p99.toFixed(3) : '—',
        samples: completed ? r.latency.samplesCount : 0,
        error: r && 'error' in r ? String(r.error?.message ?? r.error) : undefined,
      };
    }),
  );
  return bench.tasks.map((t) => {
    const r = t.result;
    const completed = r && 'latency' in r;
    return {
      name: t.name,
      state: r?.state ?? null,
      opsPerSec: completed ? r.throughput.mean : null,
      avgMs: completed ? r.latency.mean : null,
      p99Ms: completed ? r.latency.p99 : null,
      samples: completed ? r.latency.samplesCount : 0,
    };
  });
}

const out: Record<string, unknown> = { generatedAt: new Date().toISOString(), N };

out.mountDefault = await runSuite('Mount — default tag', (b) => {
  for (const v of variants) b.add(v.name, makeMountTask(v, 'Default'));
});

out.mountSlotted = await runSuite('Mount — slotted (asChild / render)', (b) => {
  for (const v of variants) {
    if (v.name === 'plain-button') continue; // no slotting capability
    b.add(v.name, makeMountTask(v, 'Slotted'));
  }
});

out.updateDefault = await runSuite('Re-render — default tag (props change)', (b) => {
  for (const v of variants) {
    const t = makeUpdateTask(v, 'Default');
    b.add(v.name, t.fn, { beforeEach: t.beforeEach, afterEach: t.afterEach });
  }
});

out.updateSlotted = await runSuite('Re-render — slotted (props change)', (b) => {
  for (const v of variants) {
    if (v.name === 'plain-button') continue;
    const t = makeUpdateTask(v, 'Slotted');
    b.add(v.name, t.fn, { beforeEach: t.beforeEach, afterEach: t.afterEach });
  }
});

await writeFile(resolve(root, 'results/runtime.json'), JSON.stringify(out, null, 2));
console.log('\nWrote results/runtime.json');

await GlobalRegistrator.unregister();
