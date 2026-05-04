/**
 * Re-runs babel-plugin-react-compiler with the diagnostics logger so we can capture and
 * persist the *reason* each bailout happened. Used to enrich the report.
 */
import { transformAsync } from '@babel/core';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const inDir = resolve(root, 'src/implementations');

const targets = ['plain-button', 'manual-clone', 'radix-slot', 'base-ui-render', 'ariakit-role', 'custom-slot'];

interface Diagnostic {
  file: string;
  fnName: string | null;
  reason: string;
  description?: string;
  loc?: unknown;
}

const diagnostics: Diagnostic[] = [];

for (const name of targets) {
  const inFile = resolve(inDir, `${name}.tsx`);
  const source = await readFile(inFile, 'utf8');

  await transformAsync(source, {
    filename: inFile,
    babelrc: false,
    configFile: false,
    presets: [['@babel/preset-typescript', { isTSX: true, allExtensions: true }]],
    plugins: [
      ['babel-plugin-react-compiler', {
        target: '19',
        panicThreshold: 'none',
        logger: {
          logEvent(_filename: string, event: unknown) {
            const e = event as {
              kind?: string;
              detail?: { reason?: string; description?: string; loc?: unknown };
              fnName?: string | null;
              fnLoc?: unknown;
            };
            if (e?.kind === 'CompileError' || e?.kind === 'CompileSkip') {
              diagnostics.push({
                file: name,
                fnName: e.fnName ?? null,
                reason: e.detail?.reason ?? e.kind,
                description: e.detail?.description,
                loc: e.detail?.loc ?? e.fnLoc,
              });
            }
          },
        },
      }],
    ],
    sourceType: 'module',
  });
}

console.log('\n=== React Compiler bailout diagnostics ===\n');
if (diagnostics.length === 0) {
  console.log('(no bailouts)');
} else {
  for (const d of diagnostics) {
    console.log(`${d.file} (fn: ${d.fnName ?? '?'})`);
    console.log(`  reason: ${d.reason}`);
    if (d.description) console.log(`  desc:   ${d.description}`);
    console.log();
  }
}

await writeFile(
  resolve(root, 'results/compiler-bailouts.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), diagnostics }, null, 2),
);
console.log('Wrote results/compiler-bailouts.json');
