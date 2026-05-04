/**
 * Compiles each implementation through babel-plugin-react-compiler.
 * Output goes to src/implementations/compiled/<name>.tsx as ES modules with JSX preserved.
 *
 * The compiler emits memoization scaffolding (the `_c(N)` cache + `useMemoCache` calls).
 * On React 19 these helpers are built into React itself, so the runtime cost is small.
 */
import { transformAsync } from '@babel/core';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

const targets = [
  'plain-button',
  'manual-clone',
  'radix-slot',
  'base-ui-render',
  'ariakit-role',
  'custom-slot',
];

const passes: { label: string; inDir: string; outDir: string }[] = [
  {
    label: 'implementations',
    inDir: resolve(root, 'src/implementations'),
    outDir: resolve(root, 'src/implementations/compiled'),
  },
  {
    label: 'scenarios',
    inDir: resolve(root, 'src/scenarios'),
    outDir: resolve(root, 'src/scenarios/compiled'),
  },
];

for (const p of passes) {
  await mkdir(p.outDir, { recursive: true });
}

interface CompileResult {
  pass: string;
  name: string;
  inputBytes: number;
  outputBytes: number;
  compiledFunctions: number;
}

const results: CompileResult[] = [];

for (const pass of passes) {
for (const name of targets) {
  const inFile = resolve(pass.inDir, `${name}.tsx`);
  const outFile = resolve(pass.outDir, `${name}.tsx`);
  const source = await readFile(inFile, 'utf8');

  const result = await transformAsync(source, {
    filename: inFile,
    babelrc: false,
    configFile: false,
    presets: [
      ['@babel/preset-typescript', { isTSX: true, allExtensions: true }],
    ],
    plugins: [
      ['babel-plugin-react-compiler', {
        target: '19',
        // Default panic threshold bails on any error; set to "none" so we always emit something.
        panicThreshold: 'none',
      }],
    ],
    sourceType: 'module',
  });

  if (!result?.code) {
    throw new Error(`Compiler returned no code for ${name}`);
  }

  // Detect compiler scaffolding so we can confirm it actually ran on this file.
  // The compiler imports `c as _c` from "react/compiler-runtime" and emits `_c(N)` calls.
  const compiledFunctions = (result.code.match(/_c\(\d+\)/g) ?? []).length;

  // Re-emit JSX using preset-react in classic-runtime is unnecessary — we kept JSX off in the
  // first pass by only running preset-typescript without the React preset. But preset-typescript
  // strips type syntax and leaves JSX intact. We want JSX preserved so esbuild can transform it
  // identically to the uncompiled version. Verify it's still in the output.
  await writeFile(outFile, result.code);
  results.push({
    pass: pass.label,
    name,
    inputBytes: Buffer.byteLength(source),
    outputBytes: Buffer.byteLength(result.code),
    compiledFunctions,
  });
}
}

console.log('\n=== React Compiler pass ===\n');
console.table(results);

const totalCompiled = results.filter((r) => r.compiledFunctions > 0).length;
console.log(`Compiled ${totalCompiled}/${results.length} files (${results.length - totalCompiled} bailed out)`);
