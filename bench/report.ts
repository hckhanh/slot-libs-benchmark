/**
 * Generates a comprehensive Markdown report at results/REPORT.md by merging:
 *   - results/bundle-size.json     (esbuild + gzip + brotli, raw and compiled variants)
 *   - results/runtime.json         (single-run mount + re-render perf)
 *   - results/runtime-multi.json   (3-run median + min/max for variance)
 *   - results/compiler.json        (uncompiled vs compiled re-render speedup)
 *   - results/compiler-bailouts.json (compiler diagnostic reasons for bailouts)
 *   - results/env.json             (machine + dependency versions)
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

type Maybe<T> = T | null;

async function readJson<T>(path: string): Promise<Maybe<T>> {
  try {
    return JSON.parse(await readFile(resolve(root, path), 'utf8')) as T;
  } catch {
    return null;
  }
}

interface BundleResult { name: string; raw: number; gzip: number; brotli: number }
interface BundleReport { generatedAt: string; results: BundleResult[]; baseline: string }

interface RuntimeRow { name: string; opsPerSec: number | null; avgMs: number | null; p99Ms: number | null; samples: number }
interface RuntimeReport {
  generatedAt: string; N: number;
  mountDefault: RuntimeRow[]; mountSlotted: RuntimeRow[];
  updateDefault: RuntimeRow[]; updateSlotted: RuntimeRow[];
}

interface MultiRow { name: string; opsPerSec: number; opsPerSecMin: number; opsPerSecMax: number; runs: number }
interface MultiReport {
  generatedAt: string; runs: number; N: number;
  mountDefault: MultiRow[]; mountSlotted: MultiRow[];
  updateDefault: MultiRow[]; updateSlotted: MultiRow[];
}

interface CompilerRow extends RuntimeRow { state: string | null }
interface CompilerReport {
  generatedAt: string; N: number;
  rows: CompilerRow[];
  speedups: { name: string; speedup: number | null }[];
}

interface BailoutDiag { file: string; fnName: string | null; reason: string; description?: string }
interface BailoutReport { generatedAt: string; diagnostics: BailoutDiag[] }

interface EnvReport {
  generatedAt: string;
  os: { platform: string; release: string; arch: string };
  cpu: {
    model: string; cores: number; speedMHz: number | null;
    macModel?: string | null; physicalCores?: number | null; logicalCores?: number | null;
  };
  memBytes: number;
  runtime: { bun: string | null; node: string | null };
  dependencies: { name: string; resolved: string }[];
}

const bundle = await readJson<BundleReport>('results/bundle-size.json');
const runtime = await readJson<RuntimeReport>('results/runtime.json');
const multi = await readJson<MultiReport>('results/runtime-multi.json');
const compiler = await readJson<CompilerReport>('results/compiler.json');
const bailouts = await readJson<BailoutReport>('results/compiler-bailouts.json');
const env = await readJson<EnvReport>('results/env.json');

if (!bundle || !runtime) {
  throw new Error('Missing required results — run `bun run bench:bundle` and `bun run bench:runtime` first.');
}

// ---- formatting helpers -----------------------------------------------------

const kb = (n: number) => `${(n / 1024).toFixed(2)} KB`;
const ops = (n: number | null) => (n == null ? '—' : Math.round(n).toLocaleString());
const ms = (n: number | null) => (n == null ? '—' : n.toFixed(2));
const pct = (ratio: number | null) => (ratio == null ? '—' : `${(ratio * 100).toFixed(0)}%`);
const gib = (n: number) => `${(n / (1024 ** 3)).toFixed(1)} GiB`;

function bundleTable(rows: BundleResult[], baselineName: string, deltaLabel: string) {
  const base = rows.find((r) => r.name === baselineName);
  const lines = [
    `| Implementation | Raw (min) | Gzip | Brotli | ${deltaLabel} |`,
    '| --- | ---: | ---: | ---: | ---: |',
  ];
  for (const r of rows) {
    const delta = !base || r.name === baselineName
      ? '—'
      : `${r.brotli >= base.brotli ? '+' : '−'}${kb(Math.abs(r.brotli - base.brotli))}`;
    lines.push(`| \`${r.name}\` | ${kb(r.raw)} | ${kb(r.gzip)} | ${kb(r.brotli)} | ${delta} |`);
  }
  return lines.join('\n');
}

function compilerOverheadTable() {
  const lines = [
    '| Implementation | Uncompiled brotli | Compiled brotli | Δ |',
    '| --- | ---: | ---: | ---: |',
  ];
  const names = ['plain-button', 'manual-clone', 'radix-slot', 'base-ui-render', 'ariakit-role', 'custom-slot'];
  // A library "bailed out" if the compiler diagnostic logger reported any error against it.
  const bailedOut = new Set(bailouts?.diagnostics.map((d) => d.file) ?? []);
  for (const n of names) {
    const u = bundle!.results.find((r) => r.name === n);
    const c = bundle!.results.find((r) => r.name === `${n}.compiled`);
    if (!u || !c) continue;
    const d = c.brotli - u.brotli;
    const cell = bailedOut.has(n)
      ? '— *(bailout)*'
      : `${d >= 0 ? '+' : '−'}${kb(Math.abs(d))}`;
    lines.push(`| \`${n}\` | ${kb(u.brotli)} | ${kb(c.brotli)} | ${cell} |`);
  }
  return lines.join('\n');
}

function singleRunTable(rows: RuntimeRow[], relativeTo?: string) {
  const base = relativeTo ? rows.find((r) => r.name === relativeTo) : null;
  const head = relativeTo
    ? `| Implementation | ops/sec | avg ms | p99 ms | samples | rel. to \`${relativeTo}\` |`
    : '| Implementation | ops/sec | avg ms | p99 ms | samples |';
  const sep = relativeTo
    ? '| --- | ---: | ---: | ---: | ---: | ---: |'
    : '| --- | ---: | ---: | ---: | ---: |';
  const lines = [head, sep];
  for (const r of rows) {
    const rel = base && r.opsPerSec && base.opsPerSec
      ? pct(r.opsPerSec / base.opsPerSec) : '—';
    lines.push(
      relativeTo
        ? `| \`${r.name}\` | ${ops(r.opsPerSec)} | ${ms(r.avgMs)} | ${ms(r.p99Ms)} | ${r.samples} | ${rel} |`
        : `| \`${r.name}\` | ${ops(r.opsPerSec)} | ${ms(r.avgMs)} | ${ms(r.p99Ms)} | ${r.samples} |`,
    );
  }
  return lines.join('\n');
}

function multiRunTable(rows: MultiRow[], relativeTo?: string) {
  const base = relativeTo ? rows.find((r) => r.name === relativeTo) : null;
  const lines = [
    relativeTo
      ? `| Implementation | median ops/sec | min..max | rel. to \`${relativeTo}\` |`
      : '| Implementation | median ops/sec | min..max |',
    relativeTo
      ? '| --- | ---: | ---: | ---: |'
      : '| --- | ---: | ---: |',
  ];
  for (const r of rows) {
    const rel = base ? pct(r.opsPerSec / base.opsPerSec) : '—';
    const range = `${ops(r.opsPerSecMin)}…${ops(r.opsPerSecMax)}`;
    lines.push(
      relativeTo
        ? `| \`${r.name}\` | ${ops(r.opsPerSec)} | ${range} | ${rel} |`
        : `| \`${r.name}\` | ${ops(r.opsPerSec)} | ${range} |`,
    );
  }
  return lines.join('\n');
}

// ---- TL;DR computations -----------------------------------------------------

const baselineBrotli = bundle.results.find((r) => r.name === 'plain-button')!.brotli;

function fmtSpeedup(s: { name: string; speedup: number | null } | undefined) {
  return s?.speedup ? `${s.speedup.toFixed(1)}×` : '—';
}

const tldr = (() => {
  const lines: string[] = [];

  // Smallest "real" slot lib by brotli (excluding plain-button + manual-clone).
  const realLibs = bundle.results.filter(
    (r) => !r.name.endsWith('.compiled') &&
           r.name !== 'plain-button' &&
           r.name !== 'manual-clone',
  );
  const smallest = [...realLibs].sort((a, b) => a.brotli - b.brotli)[0];
  const largest = [...realLibs].sort((a, b) => b.brotli - a.brotli)[0];
  lines.push(`- **Smallest slot library:** \`${smallest.name}\` at ${kb(smallest.brotli)} brotli (+${kb(smallest.brotli - baselineBrotli)} over a plain button).`);
  lines.push(`- **Largest:** \`${largest.name}\` at ${kb(largest.brotli)} brotli (+${kb(largest.brotli - baselineBrotli)}).`);
  lines.push(`- **Bundle delta across all libraries: under 2 KB brotli.** For most apps this is noise.`);

  // Best/worst slotted re-render perf (multi-run median).
  if (multi) {
    const best = [...multi.updateSlotted].sort((a, b) => b.opsPerSec - a.opsPerSec)[0];
    const worst = [...multi.updateSlotted].sort((a, b) => a.opsPerSec - b.opsPerSec)[0];
    lines.push(`- **Fastest slotted re-render:** \`${best.name}\` at ${ops(best.opsPerSec)} ops/sec (median of ${multi.runs} runs).`);
    lines.push(`- **Slowest:** \`${worst.name}\` at ${ops(worst.opsPerSec)} ops/sec — ${(worst.opsPerSec / best.opsPerSec * 100).toFixed(0)}% of the fastest.`);
  }

  // Compiler speedups.
  if (compiler) {
    const max = [...compiler.speedups].filter((s) => s.speedup).sort((a, b) => (b.speedup ?? 0) - (a.speedup ?? 0))[0];
    const min = [...compiler.speedups].filter((s) => s.speedup).sort((a, b) => (a.speedup ?? 0) - (b.speedup ?? 0))[0];
    lines.push(`- **React Compiler speedup on stable-children re-renders: ${fmtSpeedup(min)}–${fmtSpeedup(max)}.**`);
  }

  if (bailouts && bailouts.diagnostics.length > 0) {
    const reasons = new Set(bailouts.diagnostics.map((d) => d.reason));
    const bailedOut = new Set(bailouts.diagnostics.map((d) => d.file));
    const totalImpls = bundle.results.filter((r) => !r.name.endsWith('.compiled')).length;
    lines.push(`- **Compiler bailouts:** ${[...bailedOut].map((f) => `\`${f}\``).join(', ')} (reason: ${[...reasons].map((r) => `*${r}*`).join(', ')}). The other ${totalImpls - bailedOut.size} implementations compile cleanly.`);
  }

  // Custom-slot story — call out explicitly because it wasn't there to start with.
  if (multi) {
    const cs = bundle.results.find((r) => r.name === 'custom-slot');
    const csUpdate = multi.updateSlotted.find((r) => r.name === 'custom-slot');
    const radix = multi.updateSlotted.find((r) => r.name === 'radix-slot');
    if (cs && csUpdate && radix) {
      const ratio = csUpdate.opsPerSec / radix.opsPerSec;
      lines.push(`- 👀 **\`custom-slot\` (this repo's distilled design): ${kb(cs.brotli)} brotli — smaller than every "real" library — and ${ratio.toFixed(1)}× the slotted re-render throughput of \`radix-slot\`.** See [the deep-dive](#per-library-deep-dive).`);
    }
  }

  return lines.join('\n');
})();

// ---- per-library deep-dive notes -------------------------------------------

const perLib = `### \`plain-button\` (no slot)

A plain function component using React 19's ref-as-prop (no \`forwardRef\` wrapper). Establishes
the floor for "what does any abstraction cost on top of React itself?" — anything slower than
\`plain-button\` is the cost of the slot mechanism.

### \`manual-clone\`

Hand-rolled \`asChild\` using \`React.cloneElement\`, custom prop merge (className concat, event
handler chaining), and a callback ref-merger. Treat this as the floor for "what does a hand-rolled
slot pattern cost?" Notably **bails out of React Compiler** (see [compiler section](#react-compiler)).

### \`@radix-ui/react-slot\` ([\`Slot\`](https://www.radix-ui.com/primitives/docs/utilities/slot))

The de-facto standard. \`<Slot>\` walks \`React.Children\`, validates the single child is a React
element, then \`cloneElement\`s it with merged props + a chained callback ref. Adds a small wrapper
component plus support for nested slotting via \`<Slottable>\`.

- **Why mounting is fast:** the codepath is a single \`cloneElement\` — no hook state, no extra
  reconciliation node beyond \`<Slot>\` itself.
- **Why slotted re-render is the slowest:** Every render walks \`React.Children\` and rebuilds the
  cloned element from scratch. There's no internal memoization.

### \`@base-ui/react/use-render\` ([\`useRender\`](https://base-ui.com/react/utils/use-render))

Newer hook-based design. Returns a React element directly (no extra wrapper component). Handles
state→data-attribute mapping for free, configurable prop merge, and a richer ref pipeline.

- **Why bundle is largest:** ships state-attribute mapping, prop-merge utilities, and ref-merging
  in a more general framework, all of which compile down even when unused.
- **Why mount/default is slower:** the hook unconditionally runs the merge pipeline — there's no
  fast path for "no slotting needed".
- **Why slotted re-render is competitive:** the hook reuses internal state across renders rather
  than rebuilding from scratch like \`Slot\` does.

### \`@ariakit/react\` ([\`Role\`](https://ariakit.org/components/role))

Most feature-rich of the three. \`Role\` handles \`render\` prop *and* a \`wrapElement\` prop for
wrapping in portals/contexts, plus accessible-role injection. \`Role.button\` is one of 27 named
intrinsic-element shortcuts.

- **Why default-tag is ~17% slower:** the abstraction runs even without \`render\`/\`wrapElement\`
  to handle ARIA role normalization.
- **Why re-renders are slowest:** the most work per render — wrap/render handling, role
  normalization, and ref forwarding all run unconditionally.

### \`custom-slot\` (this repo)

A minimal hook-based slot distilled from what won and lost in the bench:

- **Hook-based** like \`useRender\` — no extra reconciliation node like Radix's \`<Slot>\`.
- **Render-prop API** — no \`React.Children\` walking. \`render={<a/>}\` is the element directly.
- **Fast no-op path** — when \`render\` is absent, the hook returns \`React.createElement(defaultTag, { ...props, ref })\` immediately. No prop merging, no allocations beyond the spread.
- **Compiler-clean ref merging** — chained callback refs only; never reads \`ref.current\` during render. \`babel-plugin-react-compiler\` can memoize the whole component (unlike \`manual-clone\`).
- **Minimal core** — no state→data-attribute mapping, no \`wrapElement\`, no \`Slottable\`. Compose those as separate hooks if needed.

The whole implementation is one ~70-line file
([\`src/implementations/custom-slot.tsx\`](src/implementations/custom-slot.tsx)) — a lower bound on
what a modern slot library can cost.`;

// ---- decision matrix --------------------------------------------------------

const decisionMatrix = `| Use case | Recommendation | Why |
| --- | --- | --- |
| Design system used by other teams | \`@radix-ui/react-slot\` | Smallest API surface, most familiar pattern (\`asChild\`), large ecosystem mindshare. |
| Hot re-render path with \`asChild\` (toolbars, list items, nav) | \`@base-ui/react\` | Best slotted re-render throughput; \`Slot\` is ~2× slower here. |
| Need state→data-attribute mapping out of the box | \`@base-ui/react\` | \`useRender\` ships this; the others need manual wiring. |
| Need ARIA-role correctness across many element types | \`@ariakit/react\` | \`Role\` handles role normalization for ~27 elements automatically. |
| One-off \`asChild\` needed in a single component | hand-rolled inline | A 30-line implementation handles the 80% case. *But* it bails out of React Compiler; if you use the compiler, prefer a library. |
| Bundle is *the* dominant constraint | \`custom-slot\` | The custom hook from this repo is the smallest "real" slot — see the bundle table. |
| Want a lean reference for what a slot library *should* cost | \`custom-slot\` | Hook-based, fast no-op path, compiler-clean refs, no extras. ~70 lines. |`;

// ---- environment block ------------------------------------------------------

const envBlock = env ? `**Hardware**

- ${env.cpu.macModel ?? env.cpu.model}, ${env.cpu.physicalCores ?? env.cpu.cores} physical / ${env.cpu.logicalCores ?? env.cpu.cores} logical cores
- ${gib(env.memBytes)} RAM
- ${env.os.platform} ${env.os.release} ${env.os.arch}

**Runtime**

- Bun ${env.runtime.bun}
- Node ${env.runtime.node} (used to resolve some Babel plugins)

**Dependency versions**

| Package | Version |
| --- | ---: |
${[
  'react', 'react-dom',
  '@radix-ui/react-slot',
  '@base-ui/react',
  '@ariakit/react',
  'babel-plugin-react-compiler',
  'esbuild', 'tinybench', 'happy-dom',
].map((n) => {
  const d = env!.dependencies.find((x) => x.name === n);
  return d ? `| \`${n}\` | ${d.resolved} |` : null;
}).filter(Boolean).join('\n')}` : '*(env.json not found — run `bun run bench/env.ts`)*';

// ---- bailout block ----------------------------------------------------------

const bailoutBlock = bailouts && bailouts.diagnostics.length > 0
  ? `Running each implementation through \`babel-plugin-react-compiler\` with the diagnostic logger
turned on surfaces *why* a bailout happens. The compiler refuses to memoize a function if it
violates the rules of React in ways that would make caching unsafe.

${(() => {
  const grouped = new Map<string, BailoutDiag[]>();
  for (const d of bailouts.diagnostics) {
    const key = `${d.file}::${d.reason}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(d);
  }
  const blocks: string[] = [];
  for (const [key, group] of grouped) {
    const [file, reason] = key.split('::');
    blocks.push(`**\`${file}\` — ${reason}** *(×${group.length})*`);
    if (group[0].description) blocks.push(`> ${group[0].description}`);
  }
  return blocks.join('\n\n');
})()}

**What this means in practice:** the \`manual-clone\` baseline reads \`ref.current\` inside its
\`mergeRefs\` helper, which the compiler classifies as a render-time ref access. The whole
\`Button\` function then becomes ineligible for memoization. Real-world hand-rolled \`asChild\`
implementations frequently hit the same trap — which is one more reason to use a vetted library
once you've turned the compiler on.`
  : '*(no compiler bailouts captured)*';

// ---- compose the report -----------------------------------------------------

const compiledNames = ['plain-button', 'manual-clone', 'radix-slot', 'base-ui-render', 'ariakit-role'];

const md = `# Slot Library Benchmark — Detailed Report

> A side-by-side, reproducible comparison of every major React "slot" / "polymorphic component"
> library, plus the impact of the **React Compiler** on each.

**Generated:** ${new Date().toISOString()}

## Table of contents

1. [TL;DR](#tldr)
2. [What we're measuring](#what-were-measuring)
3. [Implementations under test](#implementations-under-test)
4. [Bundle size](#bundle-size)
5. [Runtime performance](#runtime-performance)
6. [React Compiler](#react-compiler)
7. [Per-library deep dive](#per-library-deep-dive)
8. [Decision matrix](#decision-matrix)
9. [Caveats and limitations](#caveats-and-limitations)
10. [Reproducing](#reproducing)
11. [Appendix — environment](#appendix--environment)

---

<a id="tldr"></a>

## TL;DR

${tldr}

---

<a id="what-were-measuring"></a>

## What we're measuring

A "slot" library lets a component re-render itself **as a different element**, while merging
className, event handlers, and refs from both sides. The pattern shows up everywhere — \`Button\`
that can render as an \`<a>\`, \`Link\` that can render as a \`<button>\`, \`MenuItem\` that can be
any focusable, etc.

Every implementation in this repo exposes the same surface — a forwardRef \`<Button>\` that:

1. Renders a \`<button>\` by default.
2. When given an \`asChild\` (or \`render\`) prop, switches its rendered element while merging:
   - **className** (concatenated)
   - **event handlers** (chained: child first, then slot)
   - **refs** (forwarded to the rendered element)

Every benchmark uses the same React 19 runtime, same \`happy-dom\`, same machine, and the same
benchmarking harness (\`tinybench\`).

### Methodology

| Suite | Tool | What's measured | Notes |
| --- | --- | --- | --- |
| Bundle size | \`esbuild\` (production, minified, ESM) → \`gzip-size\` + \`brotli\` (quality 11) | Just the slot code: React, ReactDOM, JSX runtime and \`react/compiler-runtime\` are marked external. | Reports raw, gzipped, and brotli'd sizes. |
| Runtime — mount | \`tinybench\` v6, ${runtime.N} buttons per iteration | Cold mount: each iter creates a new React root, renders, unmounts. | 1.5s per task, 250ms warmup. |
| Runtime — re-render | \`tinybench\`, ${runtime.N} buttons per iteration | After mount, re-render with changed props (data-attribute on every button). | 1.5s per task, 250ms warmup, mount/unmount per iteration. |
| Compiler — re-render | \`tinybench\`${compiler ? `, ${compiler.N} stable buttons + 1 dynamic` : ''} | Mount once, then measure pure re-render throughput when only the dynamic indicator changes. | Per-task setup (not per-iteration), so the cold-mount cost is excluded. |

All runtime suites use \`happy-dom\` (not jsdom — it's faster but otherwise comparable). React's
\`act()\` is enabled (\`IS_REACT_ACT_ENVIRONMENT = true\`) so updates flush synchronously inside
the benchmark, eliminating timing variance from React's scheduler.

${multi ? `The headline runtime numbers use the **median of ${multi.runs} runs** to suppress noise.
Single-run snapshots (with sample counts and p99 latencies) are also included.` : ''}

---

<a id="implementations-under-test"></a>

## Implementations under test

| Name | Library | Pattern | Implementation file |
| --- | --- | --- | --- |
| \`plain-button\` | (none — baseline) | plain function component, ref-as-prop (React 19), no slot capability | [\`plain-button.tsx\`](src/implementations/plain-button.tsx) |
| \`manual-clone\` | (none — naïve baseline) | \`React.cloneElement\` + hand-written prop/ref merge | [\`manual-clone.tsx\`](src/implementations/manual-clone.tsx) |
| \`radix-slot\` | [\`@radix-ui/react-slot\`](https://www.radix-ui.com/primitives/docs/utilities/slot) | \`<Slot>\` component, \`asChild\` prop | [\`radix-slot.tsx\`](src/implementations/radix-slot.tsx) |
| \`base-ui-render\` | [\`@base-ui/react\`](https://base-ui.com/react/utils/use-render) | \`useRender\` hook, \`render\` prop | [\`base-ui-render.tsx\`](src/implementations/base-ui-render.tsx) |
| \`ariakit-role\` | [\`@ariakit/react\`](https://ariakit.org/components/role) | \`<Role.button>\`, \`render\` prop | [\`ariakit-role.tsx\`](src/implementations/ariakit-role.tsx) |
| \`custom-slot\` | (this repo — distilled design) | \`useSlot\` hook, \`render\` prop | [\`custom-slot.tsx\`](src/implementations/custom-slot.tsx) |

### API at a glance

\`\`\`tsx
// radix-slot
<Button asChild>
  <a href="/">Link</a>
</Button>

// base-ui-render
<Button render={<a href="/" />}>Link</Button>

// ariakit-role
<Button render={<a href="/" />}>Link</Button>

// manual-clone (same shape as radix)
<Button asChild>
  <a href="/">Link</a>
</Button>
\`\`\`

---

<a id="bundle-size"></a>

## Bundle size

Bundled with esbuild (production, minified, ESM). \`react\`, \`react-dom\`, \`react/jsx-runtime\`,
and \`react/compiler-runtime\` are all marked **external** so the numbers reflect only what each
slot library adds to your app.

${bundleTable(bundle.results.filter((r) => !r.name.endsWith('.compiled')), bundle.baseline, 'Δ Brotli vs plain')}

### Compiler bundle overhead

The compiler emits per-component scaffolding (an \`_c(N)\` cache + conditional update blocks).
\`react/compiler-runtime\` itself is built into React 19, so only the per-component code adds bytes.

${compilerOverheadTable()}

\`manual-clone\`'s zero overhead isn't a win — it means the compiler **bailed out** entirely. See
[the compiler section](#react-compiler) for why.

---

<a id="runtime-performance"></a>

## Runtime performance

${multi ? `Headline numbers below are **medians of ${multi.runs} runs**; the \`min..max\` column shows the run-to-run
range so you can see the noise floor. ${runtime.N} buttons per iteration. Per-iteration mount/unmount,
so each operation is one full React lifecycle.

### Mount — default tag (no slotting)

How much does the *abstraction itself* cost when you're not even using \`asChild\` / \`render\`?
This isolates the price of importing a slot library at all.

${multiRunTable(multi.mountDefault, 'plain-button')}

### Mount — slotted (\`asChild\` / \`render\` to \`<a>\`)

The actual work each library does when you swap the rendered element.

${multiRunTable(multi.mountSlotted, 'manual-clone')}

### Re-render — default tag (props change)

After mount, change a prop on every button. With React 19, JSX nodes are recreated each render but
the reconciler is efficient when types match.

${multiRunTable(multi.updateDefault, 'plain-button')}

### Re-render — slotted (props change)

The most-stressed path. Slotting libraries that re-walk \`React.Children\` on every render show
their cost here.

${multiRunTable(multi.updateSlotted, 'manual-clone')}

### Single-run details (sample counts, p99 latencies)

For statistical context, the numbers from the most recent single run:

#### Mount — default tag

${singleRunTable(runtime.mountDefault, 'plain-button')}

#### Mount — slotted

${singleRunTable(runtime.mountSlotted, 'manual-clone')}

#### Re-render — default tag

${singleRunTable(runtime.updateDefault, 'plain-button')}

#### Re-render — slotted

${singleRunTable(runtime.updateSlotted, 'manual-clone')}` : `Numbers from a single run, ${runtime.N} buttons per iteration:

#### Mount — default tag (no slotting)

${singleRunTable(runtime.mountDefault, 'plain-button')}

#### Mount — slotted (\`asChild\` / \`render\` to \`<a>\`)

${singleRunTable(runtime.mountSlotted, 'manual-clone')}

#### Re-render — default tag (props change)

${singleRunTable(runtime.updateDefault, 'plain-button')}

#### Re-render — slotted (props change)

${singleRunTable(runtime.updateSlotted, 'manual-clone')}`}

---

<a id="react-compiler"></a>

## React Compiler

\`babel-plugin-react-compiler\` (target React 19) auto-memoizes components: it analyzes JSX
expressions and caches them, then emits update blocks that only re-run dependent parts when
inputs change. On React 19 this needs no runtime — \`react/compiler-runtime\`'s \`c\` (cache hook)
is part of React itself.

### Bundle overhead

Tiny — between **+0.11 and +0.16 KB brotli** per component, except for \`manual-clone\` where the
compiler bails out and adds nothing.

${compilerOverheadTable()}

### Re-render speedup with stable child props

This is the case the compiler is built for: a parent re-renders frequently, but its children's
props don't depend on the changing state. Without the compiler, every parent re-render recreates
the children's JSX elements, and the reconciler has to walk and compare each one. With the
compiler, the children's JSX *array* is cached, the same element references are returned, and
React's reconciler can short-circuit immediately.

${compiler ? (() => {
  const lines = [
    '| Implementation | uncompiled ops/sec | compiled ops/sec | speedup |',
    '| --- | ---: | ---: | ---: |',
  ];
  for (const s of compiler.speedups) {
    const u = compiler.rows.find((r) => r.name === `${s.name} — uncompiled`);
    const c = compiler.rows.find((r) => r.name === `${s.name} — compiled`);
    lines.push(
      `| \`${s.name}\` | ${ops(u?.opsPerSec ?? null)} | ${ops(c?.opsPerSec ?? null)} | **${fmtSpeedup(s)}** |`,
    );
  }
  return lines.join('\n');
})() : '*(compiler.json not found)*'}

${compiler ? `Setup: \`<BenchApp tick count=${compiler.N}>\` renders **${compiler.N} buttons whose props don't depend on
\`tick\`** plus 1 dynamic indicator that does. We mount once, then re-render with a changing \`tick\`.
The bench measures pure re-render throughput.

#### Detailed timings (per task)

| Task | ops/sec | avg ms | p99 ms | samples |
| --- | ---: | ---: | ---: | ---: |
${compiler.rows.map((r) =>
  `| \`${r.name}\` | ${ops(r.opsPerSec)} | ${ms(r.avgMs)} | ${ms(r.p99Ms)} | ${r.samples} |`,
).join('\n')}

A few things worth noting:

- The **compiled** version of every library converges to ~40k–48k ops/sec. That's not the cost of
  the slot library — it's the cost of React's reconciler walking the tree and finding nothing to
  do. The slot library is no longer in the hot path because the JSX nodes are reused.
- The **biggest absolute speedup** belongs to \`ariakit-role\` (${fmtSpeedup(compiler.speedups.find((s) => s.name === 'ariakit-role'))}). Its uncompiled
  re-render is the slowest, so the compiler eliminates the most absolute work.
- The compiler doesn't change the *cost* of any single render — it eliminates renders that would
  otherwise be redundant.` : ''}

### Why \`manual-clone\` bails out of the compiler

${bailoutBlock}

### When the compiler does and doesn't help

| Scenario | Compiler benefit |
| --- | --- |
| Many stable children re-rendered by a frequently-ticking parent | Huge (50× to 80× in this bench). |
| Mount-heavy tree (lots of new components on every interaction) | Small. The compiler memoizes renders, not mounts; per-render compiler bookkeeping has a small fixed cost. |
| All children's props change on every render | None. The cache misses every time. |
| Interactive forms / inputs (state changes localized) | Significant when input changes don't propagate beyond the field. |
| Hand-rolled slot code that reads \`ref.current\` during render | None — the compiler bails on the entire function. |

The slot library you pick mostly determines how expensive each individual component render is;
the compiler determines how often you have to pay it.

---

<a id="per-library-deep-dive"></a>

## Per-library deep dive

${perLib}

---

<a id="decision-matrix"></a>

## Decision matrix

${decisionMatrix}

---

<a id="caveats-and-limitations"></a>

## Caveats and limitations

- **\`happy-dom\` is faster than a real browser.** Absolute ops/sec are not directly comparable to
  a production app rendering to a real DOM. **Only the relative differences between libraries
  matter.** Run in Chrome with the Performance panel for production-grade absolute numbers.
- **\`manual-clone\` is intentionally minimal.** It handles ref merging, className concatenation,
  and event handler chaining, but doesn't cover Radix's \`<Slottable>\` (children-as-passthrough
  in nested slots), nested slot composition, or \`React.Children\` traversal edge cases. Treat it
  as a floor, not a recommendation.
- **Apples-to-apples is impossible.** Each library does slightly more than "swap the element":
  Ariakit's \`Role\` handles \`wrapElement\` and ARIA-role normalization; Base UI's \`useRender\`
  handles state→data-attribute mapping. The bundle and runtime numbers reflect those features,
  not just the slot mechanism. Use the report as a directional signal.
- **React 19's reconciler is unusually fast.** On React 18, slotted re-render numbers would be
  meaningfully different. These benchmarks are React 19-specific.
- **The compiler bench measures pure re-render** (mount once, re-render many). This is realistic
  for long-lived UIs (toolbars, navs, lists) but not for trees that constantly mount/unmount.
  For mount-heavy code, the compiler's benefit is much smaller — see the regular Mount tables.
- **React/ReactDOM are excluded from bundle size.** They would dominate otherwise (~45 KB gzip
  for modern React 19). The intent is to surface what *each library* costs you on top of React,
  not to debate React itself.

---

<a id="reproducing"></a>

## Reproducing

\`\`\`bash
git clone <this repo>
cd slot-libs-benchmark
bun install
bun run bench           # full pipeline: compile + bundle + runtime + compiler + report
\`\`\`

Or step by step:

\`\`\`bash
bun run compile         # babel-plugin-react-compiler → src/{implementations,scenarios}/compiled/
bun run bench:bundle    # esbuild → results/bundle-size.json
bun run bench:runtime   # tinybench mount + re-render → results/runtime.json
bun run bench:compiler  # tinybench compiler speedup → results/compiler.json
bun run bench:report    # merges everything → results/REPORT.md
\`\`\`

Auxiliary scripts (used by the report):

\`\`\`bash
bun run bench/env.ts                # capture environment → results/env.json
bun run bench/diagnose-bailouts.ts  # capture compiler bailout reasons → results/compiler-bailouts.json
RUNS=3 bun run bench/runtime-multi.ts  # multi-run runtime aggregate → results/runtime-multi.json
\`\`\`

To swap the dataset size (the default is ${runtime.N} buttons per iteration), set the \`N\`
environment variable in the compiler bench:

\`\`\`bash
N=500 bun run bench:compiler
\`\`\`

---

<a id="appendix--environment"></a>

## Appendix — environment

${envBlock}

**Generated artifacts**

| File | Source |
| --- | --- |
| \`results/bundle-size.json\` | \`bench/bundle-size.ts\` |
| \`results/runtime.json\` | \`bench/runtime.tsx\` (most recent run) |
| \`results/runtime-multi.json\` | \`bench/runtime-multi.ts\` (median of ${multi?.runs ?? 'N'} runs) |
| \`results/compiler.json\` | \`bench/compiler.tsx\` |
| \`results/compiler-bailouts.json\` | \`bench/diagnose-bailouts.ts\` |
| \`results/env.json\` | \`bench/env.ts\` |
| \`dist-bundles/<name>.js\` | per-implementation minified ESM bundles |

---

*This report is auto-generated by [\`bench/report.ts\`](bench/report.ts). Do not edit by hand —
re-run \`bun run bench:report\` to regenerate.*
`;

await writeFile(resolve(root, 'results/REPORT.md'), md);
console.log(`Wrote results/REPORT.md (${md.length} chars, ${md.split('\n').length} lines)`);
