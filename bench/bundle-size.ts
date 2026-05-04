/**
 * Bundles each implementation in isolation and reports raw + gzip + brotli sizes.
 * React/ReactDOM are marked external — we only measure what the slot library adds.
 */
import { build } from 'esbuild';
import { gzipSize } from 'gzip-size';
import { brotliCompressSync, constants as zlibConstants } from 'node:zlib';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const outDir = resolve(root, 'dist-bundles');

await mkdir(outDir, { recursive: true });

interface Target {
  name: string;
  entry: string;
}

const targets: Target[] = [
  { name: 'plain-button', entry: 'src/implementations/plain-button.tsx' },
  { name: 'manual-clone', entry: 'src/implementations/manual-clone.tsx' },
  { name: 'radix-slot', entry: 'src/implementations/radix-slot.tsx' },
  { name: 'base-ui-render', entry: 'src/implementations/base-ui-render.tsx' },
  { name: 'ariakit-role', entry: 'src/implementations/ariakit-role.tsx' },
  { name: 'custom-slot', entry: 'src/implementations/custom-slot.tsx' },
  // React-Compiler-compiled variants — same surface, but with memoization scaffolding.
  // `react/compiler-runtime` is part of React 19 so it stays external.
  { name: 'plain-button.compiled', entry: 'src/implementations/compiled/plain-button.tsx' },
  { name: 'manual-clone.compiled', entry: 'src/implementations/compiled/manual-clone.tsx' },
  { name: 'radix-slot.compiled', entry: 'src/implementations/compiled/radix-slot.tsx' },
  { name: 'base-ui-render.compiled', entry: 'src/implementations/compiled/base-ui-render.tsx' },
  { name: 'ariakit-role.compiled', entry: 'src/implementations/compiled/ariakit-role.tsx' },
  { name: 'custom-slot.compiled', entry: 'src/implementations/compiled/custom-slot.tsx' },
];

interface Result {
  name: string;
  raw: number;
  gzip: number;
  brotli: number;
}

const results: Result[] = [];

for (const target of targets) {
  const outFile = resolve(outDir, `${target.name}.js`);
  await build({
    entryPoints: [resolve(root, target.entry)],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react/compiler-runtime'],
    outfile: outFile,
    legalComments: 'none',
    treeShaking: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  });

  const code = await readFile(outFile);
  const raw = code.byteLength;
  const gzip = await gzipSize(code);
  const brotli = brotliCompressSync(code, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  }).byteLength;

  results.push({ name: target.name, raw, gzip, brotli });
}

const baseline = results.find((r) => r.name === 'plain-button')!;

const fmt = (n: number) => `${(n / 1024).toFixed(2)} KB (${n} B)`;
const delta = (n: number, base: number) => {
  const d = n - base;
  const sign = d >= 0 ? '+' : '−';
  return `${sign}${(Math.abs(d) / 1024).toFixed(2)} KB`;
};

console.log('\n=== Bundle Size (production, minified, React excluded) ===\n');
console.log('Implementation       Raw                  Gzip                 Brotli               Δ Brotli vs plain');
console.log('───────────────────  ───────────────────  ───────────────────  ───────────────────  ─────────────────');
for (const r of results) {
  const dt = r.name === 'plain-button' ? '—' : delta(r.brotli, baseline.brotli);
  console.log(
    `${r.name.padEnd(19)}  ${fmt(r.raw).padEnd(19)}  ${fmt(r.gzip).padEnd(19)}  ${fmt(r.brotli).padEnd(19)}  ${dt}`,
  );
}

await writeFile(
  resolve(root, 'results/bundle-size.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), results, baseline: 'plain-button' }, null, 2),
);

console.log('\nWrote results/bundle-size.json');
