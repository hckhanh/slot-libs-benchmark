# Slot Library Benchmark — Detailed Report

> A side-by-side, reproducible comparison of every major React "slot" / "polymorphic component"
> library, plus the impact of the **React Compiler** on each.

**Generated:** 2026-05-04T17:26:41.785Z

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

- **Smallest slot library:** `custom-slot` at 0.38 KB brotli (+0.27 KB over a plain button).
- **Largest:** `base-ui-render` at 1.73 KB brotli (+1.62 KB).
- **Bundle delta across all libraries: under 2 KB brotli.** For most apps this is noise.
- **Fastest slotted re-render:** `manual-clone` at 457 ops/sec (median of 3 runs).
- **Slowest:** `radix-slot` at 227 ops/sec — 50% of the fastest.
- **React Compiler speedup on stable-children re-renders: 54.4×–75.7×.**
- **Compiler bailouts:** `manual-clone` (reason: *Cannot access refs during render*). The other 5 implementations compile cleanly.
- 👀 **`custom-slot` (this repo's distilled design): 0.38 KB brotli — smaller than every "real" library — and 1.9× the slotted re-render throughput of `radix-slot`.** See [the deep-dive](#per-library-deep-dive).

---

<a id="what-were-measuring"></a>

## What we're measuring

A "slot" library lets a component re-render itself **as a different element**, while merging
className, event handlers, and refs from both sides. The pattern shows up everywhere — `Button`
that can render as an `<a>`, `Link` that can render as a `<button>`, `MenuItem` that can be
any focusable, etc.

Every implementation in this repo exposes the same surface — a forwardRef `<Button>` that:

1. Renders a `<button>` by default.
2. When given an `asChild` (or `render`) prop, switches its rendered element while merging:
   - **className** (concatenated)
   - **event handlers** (chained: child first, then slot)
   - **refs** (forwarded to the rendered element)

Every benchmark uses the same React 19 runtime, same `happy-dom`, same machine, and the same
benchmarking harness (`tinybench`).

### Methodology

| Suite | Tool | What's measured | Notes |
| --- | --- | --- | --- |
| Bundle size | `esbuild` (production, minified, ESM) → `gzip-size` + `brotli` (quality 11) | Just the slot code: React, ReactDOM, JSX runtime and `react/compiler-runtime` are marked external. | Reports raw, gzipped, and brotli'd sizes. |
| Runtime — mount | `tinybench` v6, 200 buttons per iteration | Cold mount: each iter creates a new React root, renders, unmounts. | 1.5s per task, 250ms warmup. |
| Runtime — re-render | `tinybench`, 200 buttons per iteration | After mount, re-render with changed props (data-attribute on every button). | 1.5s per task, 250ms warmup, mount/unmount per iteration. |
| Compiler — re-render | `tinybench`, 200 stable buttons + 1 dynamic | Mount once, then measure pure re-render throughput when only the dynamic indicator changes. | Per-task setup (not per-iteration), so the cold-mount cost is excluded. |

All runtime suites use `happy-dom` (not jsdom — it's faster but otherwise comparable). React's
`act()` is enabled (`IS_REACT_ACT_ENVIRONMENT = true`) so updates flush synchronously inside
the benchmark, eliminating timing variance from React's scheduler.

The headline runtime numbers use the **median of 3 runs** to suppress noise.
Single-run snapshots (with sample counts and p99 latencies) are also included.

---

<a id="implementations-under-test"></a>

## Implementations under test

| Name | Library | Pattern | Implementation file |
| --- | --- | --- | --- |
| `plain-button` | (none — baseline) | plain function component, ref-as-prop (React 19), no slot capability | [`plain-button.tsx`](src/implementations/plain-button.tsx) |
| `manual-clone` | (none — naïve baseline) | `React.cloneElement` + hand-written prop/ref merge | [`manual-clone.tsx`](src/implementations/manual-clone.tsx) |
| `radix-slot` | [`@radix-ui/react-slot`](https://www.radix-ui.com/primitives/docs/utilities/slot) | `<Slot>` component, `asChild` prop | [`radix-slot.tsx`](src/implementations/radix-slot.tsx) |
| `base-ui-render` | [`@base-ui/react`](https://base-ui.com/react/utils/use-render) | `useRender` hook, `render` prop | [`base-ui-render.tsx`](src/implementations/base-ui-render.tsx) |
| `ariakit-role` | [`@ariakit/react`](https://ariakit.org/components/role) | `<Role.button>`, `render` prop | [`ariakit-role.tsx`](src/implementations/ariakit-role.tsx) |
| `custom-slot` | (this repo — distilled design) | `useSlot` hook, `render` prop | [`custom-slot.tsx`](src/implementations/custom-slot.tsx) |

### API at a glance

```tsx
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
```

---

<a id="bundle-size"></a>

## Bundle size

Bundled with esbuild (production, minified, ESM). `react`, `react-dom`, `react/jsx-runtime`,
and `react/compiler-runtime` are all marked **external** so the numbers reflect only what each
slot library adds to your app.

| Implementation | Raw (min) | Gzip | Brotli | Δ Brotli vs plain |
| --- | ---: | ---: | ---: | ---: |
| `plain-button` | 0.17 KB | 0.14 KB | 0.11 KB | — |
| `manual-clone` | 0.67 KB | 0.41 KB | 0.36 KB | +0.25 KB |
| `radix-slot` | 2.19 KB | 0.99 KB | 0.91 KB | +0.80 KB |
| `base-ui-render` | 4.45 KB | 1.93 KB | 1.73 KB | +1.62 KB |
| `ariakit-role` | 1.93 KB | 0.94 KB | 0.85 KB | +0.74 KB |
| `custom-slot` | 0.77 KB | 0.43 KB | 0.38 KB | +0.27 KB |

### Compiler bundle overhead

The compiler emits per-component scaffolding (an `_c(N)` cache + conditional update blocks).
`react/compiler-runtime` itself is built into React 19, so only the per-component code adds bytes.

| Implementation | Uncompiled brotli | Compiled brotli | Δ |
| --- | ---: | ---: | ---: |
| `plain-button` | 0.11 KB | 0.22 KB | +0.11 KB |
| `manual-clone` | 0.36 KB | 0.36 KB | — *(bailout)* |
| `radix-slot` | 0.91 KB | 1.03 KB | +0.12 KB |
| `base-ui-render` | 1.73 KB | 1.87 KB | +0.14 KB |
| `ariakit-role` | 0.85 KB | 0.98 KB | +0.12 KB |
| `custom-slot` | 0.38 KB | 0.53 KB | +0.14 KB |

`manual-clone`'s zero overhead isn't a win — it means the compiler **bailed out** entirely. See
[the compiler section](#react-compiler) for why.

---

<a id="runtime-performance"></a>

## Runtime performance

Headline numbers below are **medians of 3 runs**; the `min..max` column shows the run-to-run
range so you can see the noise floor. 200 buttons per iteration. Per-iteration mount/unmount,
so each operation is one full React lifecycle.

### Mount — default tag (no slotting)

How much does the *abstraction itself* cost when you're not even using `asChild` / `render`?
This isolates the price of importing a slot library at all.

| Implementation | median ops/sec | min..max | rel. to `plain-button` |
| --- | ---: | ---: | ---: |
| `plain-button` | 639 | 623…650 | 100% |
| `manual-clone` | 639 | 624…652 | 100% |
| `radix-slot` | 622 | 618…658 | 97% |
| `base-ui-render` | 533 | 524…564 | 84% |
| `ariakit-role` | 518 | 499…519 | 81% |
| `custom-slot` | 610 | 607…611 | 95% |

### Mount — slotted (`asChild` / `render` to `<a>`)

The actual work each library does when you swap the rendered element.

| Implementation | median ops/sec | min..max | rel. to `manual-clone` |
| --- | ---: | ---: | ---: |
| `manual-clone` | 454 | 445…454 | 100% |
| `radix-slot` | 317 | 317…328 | 70% |
| `base-ui-render` | 432 | 431…434 | 95% |
| `ariakit-role` | 389 | 388…392 | 86% |
| `custom-slot` | 461 | 451…475 | 102% |

### Re-render — default tag (props change)

After mount, change a prop on every button. With React 19, JSX nodes are recreated each render but
the reconciler is efficient when types match.

| Implementation | median ops/sec | min..max | rel. to `plain-button` |
| --- | ---: | ---: | ---: |
| `plain-button` | 534 | 529…555 | 100% |
| `manual-clone` | 531 | 528…543 | 99% |
| `radix-slot` | 532 | 528…535 | 100% |
| `base-ui-render` | 472 | 465…477 | 88% |
| `ariakit-role` | 342 | 337…346 | 64% |
| `custom-slot` | 528 | 511…529 | 99% |

### Re-render — slotted (props change)

The most-stressed path. Slotting libraries that re-walk `React.Children` on every render show
their cost here.

| Implementation | median ops/sec | min..max | rel. to `manual-clone` |
| --- | ---: | ---: | ---: |
| `manual-clone` | 457 | 443…468 | 100% |
| `radix-slot` | 227 | 224…227 | 50% |
| `base-ui-render` | 407 | 399…413 | 89% |
| `ariakit-role` | 290 | 288…296 | 64% |
| `custom-slot` | 439 | 367…439 | 96% |

### Single-run details (sample counts, p99 latencies)

For statistical context, the numbers from the most recent single run:

#### Mount — default tag

| Implementation | ops/sec | avg ms | p99 ms | samples | rel. to `plain-button` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `plain-button` | 639 | 1.68 | 3.90 | 891 | 100% |
| `manual-clone` | 652 | 1.63 | 3.73 | 919 | 102% |
| `radix-slot` | 658 | 1.62 | 3.59 | 926 | 103% |
| `base-ui-render` | 564 | 1.90 | 4.35 | 788 | 88% |
| `ariakit-role` | 519 | 2.03 | 4.25 | 738 | 81% |
| `custom-slot` | 611 | 1.74 | 3.75 | 862 | 96% |

#### Mount — slotted

| Implementation | ops/sec | avg ms | p99 ms | samples | rel. to `manual-clone` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `manual-clone` | 454 | 2.33 | 4.96 | 645 | 100% |
| `radix-slot` | 328 | 3.19 | 5.80 | 471 | 72% |
| `base-ui-render` | 432 | 2.46 | 5.09 | 611 | 95% |
| `ariakit-role` | 392 | 2.71 | 5.63 | 553 | 86% |
| `custom-slot` | 475 | 2.24 | 4.65 | 671 | 105% |

#### Re-render — default tag

| Implementation | ops/sec | avg ms | p99 ms | samples | rel. to `plain-button` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `plain-button` | 555 | 1.88 | 4.24 | 797 | 100% |
| `manual-clone` | 543 | 1.92 | 4.44 | 781 | 98% |
| `radix-slot` | 528 | 2.02 | 4.76 | 745 | 95% |
| `base-ui-render` | 477 | 2.19 | 4.86 | 684 | 86% |
| `ariakit-role` | 342 | 3.15 | 9.22 | 476 | 62% |
| `custom-slot` | 528 | 2.05 | 5.35 | 731 | 95% |

#### Re-render — slotted

| Implementation | ops/sec | avg ms | p99 ms | samples | rel. to `manual-clone` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `manual-clone` | 468 | 2.28 | 5.69 | 657 | 100% |
| `radix-slot` | 227 | 4.61 | 8.59 | 326 | 48% |
| `base-ui-render` | 399 | 2.65 | 5.82 | 567 | 85% |
| `ariakit-role` | 296 | 3.50 | 6.56 | 428 | 63% |
| `custom-slot` | 439 | 2.38 | 5.38 | 631 | 94% |

---

<a id="react-compiler"></a>

## React Compiler

`babel-plugin-react-compiler` (target React 19) auto-memoizes components: it analyzes JSX
expressions and caches them, then emits update blocks that only re-run dependent parts when
inputs change. On React 19 this needs no runtime — `react/compiler-runtime`'s `c` (cache hook)
is part of React itself.

### Bundle overhead

Tiny — between **+0.11 and +0.16 KB brotli** per component, except for `manual-clone` where the
compiler bails out and adds nothing.

| Implementation | Uncompiled brotli | Compiled brotli | Δ |
| --- | ---: | ---: | ---: |
| `plain-button` | 0.11 KB | 0.22 KB | +0.11 KB |
| `manual-clone` | 0.36 KB | 0.36 KB | — *(bailout)* |
| `radix-slot` | 0.91 KB | 1.03 KB | +0.12 KB |
| `base-ui-render` | 1.73 KB | 1.87 KB | +0.14 KB |
| `ariakit-role` | 0.85 KB | 0.98 KB | +0.12 KB |
| `custom-slot` | 0.38 KB | 0.53 KB | +0.14 KB |

### Re-render speedup with stable child props

This is the case the compiler is built for: a parent re-renders frequently, but its children's
props don't depend on the changing state. Without the compiler, every parent re-render recreates
the children's JSX elements, and the reconciler has to walk and compare each one. With the
compiler, the children's JSX *array* is cached, the same element references are returned, and
React's reconciler can short-circuit immediately.

| Implementation | uncompiled ops/sec | compiled ops/sec | speedup |
| --- | ---: | ---: | ---: |
| `plain-button` | 825 | 47,472 | **57.5×** |
| `manual-clone` | 839 | 47,238 | **56.3×** |
| `radix-slot` | 848 | 46,130 | **54.4×** |
| `base-ui-render` | 684 | 43,746 | **63.9×** |
| `ariakit-role` | 514 | 38,866 | **75.7×** |
| `custom-slot` | 800 | 45,152 | **56.4×** |

Setup: `<BenchApp tick count=200>` renders **200 buttons whose props don't depend on
`tick`** plus 1 dynamic indicator that does. We mount once, then re-render with a changing `tick`.
The bench measures pure re-render throughput.

#### Detailed timings (per task)

| Task | ops/sec | avg ms | p99 ms | samples |
| --- | ---: | ---: | ---: | ---: |
| `plain-button — uncompiled` | 825 | 1.25 | 2.93 | 1201 |
| `plain-button — compiled` | 47,472 | 0.02 | 0.05 | 66427 |
| `manual-clone — uncompiled` | 839 | 1.22 | 2.65 | 1232 |
| `manual-clone — compiled` | 47,238 | 0.02 | 0.05 | 66345 |
| `radix-slot — uncompiled` | 848 | 1.21 | 2.70 | 1244 |
| `radix-slot — compiled` | 46,130 | 0.02 | 0.06 | 63720 |
| `base-ui-render — uncompiled` | 684 | 1.50 | 3.14 | 1001 |
| `base-ui-render — compiled` | 43,746 | 0.02 | 0.05 | 61397 |
| `ariakit-role — uncompiled` | 514 | 2.00 | 3.81 | 752 |
| `ariakit-role — compiled` | 38,866 | 0.03 | 0.08 | 52074 |
| `custom-slot — uncompiled` | 800 | 1.30 | 3.05 | 1153 |
| `custom-slot — compiled` | 45,152 | 0.02 | 0.06 | 60461 |

A few things worth noting:

- The **compiled** version of every library converges to ~40k–48k ops/sec. That's not the cost of
  the slot library — it's the cost of React's reconciler walking the tree and finding nothing to
  do. The slot library is no longer in the hot path because the JSX nodes are reused.
- The **biggest absolute speedup** belongs to `ariakit-role` (75.7×). Its uncompiled
  re-render is the slowest, so the compiler eliminates the most absolute work.
- The compiler doesn't change the *cost* of any single render — it eliminates renders that would
  otherwise be redundant.

### Why `manual-clone` bails out of the compiler

Running each implementation through `babel-plugin-react-compiler` with the diagnostic logger
turned on surfaces *why* a bailout happens. The compiler refuses to memoize a function if it
violates the rules of React in ways that would make caching unsafe.

**`manual-clone` — Cannot access refs during render** *(×2)*

> React refs are values that are not needed for rendering. Refs should only be accessed outside of render, such as in event handlers or effects. Accessing a ref value (the `current` property) during render can cause your component not to update as expected (https://react.dev/reference/react/useRef)

**What this means in practice:** the `manual-clone` baseline reads `ref.current` inside its
`mergeRefs` helper, which the compiler classifies as a render-time ref access. The whole
`Button` function then becomes ineligible for memoization. Real-world hand-rolled `asChild`
implementations frequently hit the same trap — which is one more reason to use a vetted library
once you've turned the compiler on.

### When the compiler does and doesn't help

| Scenario | Compiler benefit |
| --- | --- |
| Many stable children re-rendered by a frequently-ticking parent | Huge (50× to 80× in this bench). |
| Mount-heavy tree (lots of new components on every interaction) | Small. The compiler memoizes renders, not mounts; per-render compiler bookkeeping has a small fixed cost. |
| All children's props change on every render | None. The cache misses every time. |
| Interactive forms / inputs (state changes localized) | Significant when input changes don't propagate beyond the field. |
| Hand-rolled slot code that reads `ref.current` during render | None — the compiler bails on the entire function. |

The slot library you pick mostly determines how expensive each individual component render is;
the compiler determines how often you have to pay it.

---

<a id="per-library-deep-dive"></a>

## Per-library deep dive

### `plain-button` (no slot)

A plain function component using React 19's ref-as-prop (no `forwardRef` wrapper). Establishes
the floor for "what does any abstraction cost on top of React itself?" — anything slower than
`plain-button` is the cost of the slot mechanism.

### `manual-clone`

Hand-rolled `asChild` using `React.cloneElement`, custom prop merge (className concat, event
handler chaining), and a callback ref-merger. Treat this as the floor for "what does a hand-rolled
slot pattern cost?" Notably **bails out of React Compiler** (see [compiler section](#react-compiler)).

### `@radix-ui/react-slot` ([`Slot`](https://www.radix-ui.com/primitives/docs/utilities/slot))

The de-facto standard. `<Slot>` walks `React.Children`, validates the single child is a React
element, then `cloneElement`s it with merged props + a chained callback ref. Adds a small wrapper
component plus support for nested slotting via `<Slottable>`.

- **Why mounting is fast:** the codepath is a single `cloneElement` — no hook state, no extra
  reconciliation node beyond `<Slot>` itself.
- **Why slotted re-render is the slowest:** Every render walks `React.Children` and rebuilds the
  cloned element from scratch. There's no internal memoization.

### `@base-ui/react/use-render` ([`useRender`](https://base-ui.com/react/utils/use-render))

Newer hook-based design. Returns a React element directly (no extra wrapper component). Handles
state→data-attribute mapping for free, configurable prop merge, and a richer ref pipeline.

- **Why bundle is largest:** ships state-attribute mapping, prop-merge utilities, and ref-merging
  in a more general framework, all of which compile down even when unused.
- **Why mount/default is slower:** the hook unconditionally runs the merge pipeline — there's no
  fast path for "no slotting needed".
- **Why slotted re-render is competitive:** the hook reuses internal state across renders rather
  than rebuilding from scratch like `Slot` does.

### `@ariakit/react` ([`Role`](https://ariakit.org/components/role))

Most feature-rich of the three. `Role` handles `render` prop *and* a `wrapElement` prop for
wrapping in portals/contexts, plus accessible-role injection. `Role.button` is one of 27 named
intrinsic-element shortcuts.

- **Why default-tag is ~17% slower:** the abstraction runs even without `render`/`wrapElement`
  to handle ARIA role normalization.
- **Why re-renders are slowest:** the most work per render — wrap/render handling, role
  normalization, and ref forwarding all run unconditionally.

### `custom-slot` (this repo)

A minimal hook-based slot distilled from what won and lost in the bench:

- **Hook-based** like `useRender` — no extra reconciliation node like Radix's `<Slot>`.
- **Render-prop API** — no `React.Children` walking. `render={<a/>}` is the element directly.
- **Fast no-op path** — when `render` is absent, the hook returns `React.createElement(defaultTag, { ...props, ref })` immediately. No prop merging, no allocations beyond the spread.
- **Compiler-clean ref merging** — chained callback refs only; never reads `ref.current` during render. `babel-plugin-react-compiler` can memoize the whole component (unlike `manual-clone`).
- **Minimal core** — no state→data-attribute mapping, no `wrapElement`, no `Slottable`. Compose those as separate hooks if needed.

The whole implementation is one ~70-line file
([`src/implementations/custom-slot.tsx`](src/implementations/custom-slot.tsx)) — a lower bound on
what a modern slot library can cost.

---

<a id="decision-matrix"></a>

## Decision matrix

| Use case | Recommendation | Why |
| --- | --- | --- |
| Design system used by other teams | `@radix-ui/react-slot` | Smallest API surface, most familiar pattern (`asChild`), large ecosystem mindshare. |
| Hot re-render path with `asChild` (toolbars, list items, nav) | `@base-ui/react` | Best slotted re-render throughput; `Slot` is ~2× slower here. |
| Need state→data-attribute mapping out of the box | `@base-ui/react` | `useRender` ships this; the others need manual wiring. |
| Need ARIA-role correctness across many element types | `@ariakit/react` | `Role` handles role normalization for ~27 elements automatically. |
| One-off `asChild` needed in a single component | hand-rolled inline | A 30-line implementation handles the 80% case. *But* it bails out of React Compiler; if you use the compiler, prefer a library. |
| Bundle is *the* dominant constraint | `custom-slot` | The custom hook from this repo is the smallest "real" slot — see the bundle table. |
| Want a lean reference for what a slot library *should* cost | `custom-slot` | Hook-based, fast no-op path, compiler-clean refs, no extras. ~70 lines. |

---

<a id="caveats-and-limitations"></a>

## Caveats and limitations

- **`happy-dom` is faster than a real browser.** Absolute ops/sec are not directly comparable to
  a production app rendering to a real DOM. **Only the relative differences between libraries
  matter.** Run in Chrome with the Performance panel for production-grade absolute numbers.
- **`manual-clone` is intentionally minimal.** It handles ref merging, className concatenation,
  and event handler chaining, but doesn't cover Radix's `<Slottable>` (children-as-passthrough
  in nested slots), nested slot composition, or `React.Children` traversal edge cases. Treat it
  as a floor, not a recommendation.
- **Apples-to-apples is impossible.** Each library does slightly more than "swap the element":
  Ariakit's `Role` handles `wrapElement` and ARIA-role normalization; Base UI's `useRender`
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

```bash
git clone <this repo>
cd slot-libs-benchmark
bun install
bun run bench           # full pipeline: compile + bundle + runtime + compiler + report
```

Or step by step:

```bash
bun run compile         # babel-plugin-react-compiler → src/{implementations,scenarios}/compiled/
bun run bench:bundle    # esbuild → results/bundle-size.json
bun run bench:runtime   # tinybench mount + re-render → results/runtime.json
bun run bench:compiler  # tinybench compiler speedup → results/compiler.json
bun run bench:report    # merges everything → results/REPORT.md
```

Auxiliary scripts (used by the report):

```bash
bun run bench/env.ts                # capture environment → results/env.json
bun run bench/diagnose-bailouts.ts  # capture compiler bailout reasons → results/compiler-bailouts.json
RUNS=3 bun run bench/runtime-multi.ts  # multi-run runtime aggregate → results/runtime-multi.json
```

To swap the dataset size (the default is 200 buttons per iteration), set the `N`
environment variable in the compiler bench:

```bash
N=500 bun run bench:compiler
```

---

<a id="appendix--environment"></a>

## Appendix — environment

**Hardware**

- Apple M2 Pro, 10 physical / 10 logical cores
- 32.0 GiB RAM
- darwin 25.4.0 arm64

**Runtime**

- Bun 1.3.13
- Node v25.9.0 (used to resolve some Babel plugins)

**Dependency versions**

| Package | Version |
| --- | ---: |
| `react` | 19.2.5 |
| `react-dom` | 19.2.5 |
| `@radix-ui/react-slot` | 1.2.4 |
| `@base-ui/react` | 1.4.1 |
| `@ariakit/react` | 0.4.26 |
| `babel-plugin-react-compiler` | 1.0.0 |
| `esbuild` | 0.28.0 |
| `tinybench` | 6.0.1 |
| `happy-dom` | 20.9.0 |

**Generated artifacts**

| File | Source |
| --- | --- |
| `results/bundle-size.json` | `bench/bundle-size.ts` |
| `results/runtime.json` | `bench/runtime.tsx` (most recent run) |
| `results/runtime-multi.json` | `bench/runtime-multi.ts` (median of 3 runs) |
| `results/compiler.json` | `bench/compiler.tsx` |
| `results/compiler-bailouts.json` | `bench/diagnose-bailouts.ts` |
| `results/env.json` | `bench/env.ts` |
| `dist-bundles/<name>.js` | per-implementation minified ESM bundles |

---

*This report is auto-generated by [`bench/report.ts`](bench/report.ts). Do not edit by hand —
re-run `bun run bench:report` to regenerate.*
