# slot-libs-benchmark

A side-by-side, reproducible benchmark of every major React **slot / polymorphic-component**
library — `@radix-ui/react-slot`, `@base-ui/react` (`useRender`),
`@ariakit/react` (`Role`) — plus the impact of `babel-plugin-react-compiler` on each.

All five implementations expose the **same surface**: a `<Button>` that renders as `<button>` by
default and can switch to any other element while merging `className`, event handlers, and refs.

## 📊 The full report

**See [`results/REPORT.md`](results/REPORT.md)** — 500+ lines, methodology, multi-run medians,
per-library deep dive, React Compiler section, decision matrix, caveats, full appendix.

## TL;DR

- **Bundle:** every slot library lands between **0.87 KB and 1.56 KB brotli**. The delta between
  them (<1 KB) is noise next to React itself.
- **Runtime — mount, no slot:** `radix-slot` is essentially free; `base-ui-render` and
  `ariakit-role` cost ~15–20% over a plain button because their machinery runs unconditionally.
- **Runtime — slotted re-render:** `radix-slot` is the slowest (~50% of `manual-clone`'s
  throughput) because `<Slot>` re-walks `React.Children` every render. `base-ui-render` is the
  fastest non-naïve option here.
- **React Compiler:** a tiny **+0.1–0.16 KB brotli** per component buys **~57–77× speedup** on
  pure re-renders when child props are stable. The slot library determines per-render cost; the
  compiler determines how often you pay it.
- **Hand-rolled `asChild` bails out of the compiler entirely** because the standard
  `mergeRefs` helper reads `ref.current` during render. Use a library if you're using the
  compiler.

## Quick start

```bash
bun install
bun run bench           # compile + bundle + runtime + compiler + report (~70s)
open results/REPORT.md
```

Or step by step:

```bash
bun run compile         # babel-plugin-react-compiler → src/.../compiled/
bun run bench:bundle    # esbuild bundle sizes
bun run bench:runtime   # tinybench mount + re-render
bun run bench:compiler  # tinybench compiler speedup on stable-children re-render
bun run bench:report    # merges everything → results/REPORT.md
```

## Implementations under test

| Name             | Library                                                                         | Pattern                          |
| ---------------- | ------------------------------------------------------------------------------- | -------------------------------- |
| `plain-button`   | (none — baseline)                                                               | plain fn, React 19 ref-as-prop   |
| `manual-clone`   | (none — naïve baseline)                                                         | `cloneElement` + manual merge    |
| `radix-slot`     | [`@radix-ui/react-slot`](https://www.radix-ui.com/primitives/docs/utilities/slot) | `<Slot>` + `asChild` prop        |
| `base-ui-render` | [`@base-ui/react`](https://base-ui.com/react/utils/use-render)         | `useRender` hook + `render` prop |
| `ariakit-role`   | [`@ariakit/react`](https://ariakit.org/components/role)                           | `<Role.button>` + `render` prop  |

## Layout

```
src/implementations/         one Button per library, identical surface API
src/implementations/compiled/  same, after babel-plugin-react-compiler
src/scenarios/               BenchApp wrappers (parent ticks, children stable)
src/scenarios/compiled/      compiled BenchApps for the compiler bench
bench/compile.ts             runs babel-plugin-react-compiler over both source trees
bench/bundle-size.ts         esbuild → raw / gzip / brotli (React excluded)
bench/runtime.tsx            mount + re-render perf, default + slotted (tinybench)
bench/runtime-multi.ts       run runtime.tsx N times, aggregate median + range
bench/compiler.tsx           uncompiled vs compiled, pure re-render with stable children
bench/diagnose-bailouts.ts   capture compiler bailout reasons via diagnostic logger
bench/env.ts                 record machine + dependency versions
bench/report.ts              merges all JSON → results/REPORT.md
results/                     all JSON artifacts + REPORT.md
dist-bundles/                per-implementation minified ESM bundles
```

## Environment

Benchmarks were last run on:

- Apple M2 Pro, 10 cores, 32 GiB RAM, macOS arm64
- Bun 1.3.13, Node v25.9.0
- React 19.2.5, ReactDOM 19.2.5
- `@radix-ui/react-slot` 1.2.4 · `@base-ui/react` 1.4.1 · `@ariakit/react` 0.4.26
- `babel-plugin-react-compiler` 1.0.0

Re-running on a different machine will shift absolute ops/sec, but the relative ranking between
libraries is stable.

## Contributing

Found a slot library that should be on this list? Open an issue or a PR adding:

1. `src/implementations/<name>.tsx` (the Button + the lib import)
2. `src/scenarios/<name>.tsx` (the BenchApp wrapper)
3. Entries in `bench/bundle-size.ts` and `bench/runtime.tsx` (and the scenarios pair in
   `bench/compiler.tsx` if you want the compiler comparison too)

The compile script and report builder pick up new entries automatically as long as they follow
the naming convention.

## License

MIT — see [LICENSE](LICENSE).
