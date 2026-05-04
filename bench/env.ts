/**
 * Captures the benchmark environment so REPORT.md can cite real, verifiable numbers.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpus, platform, arch, totalmem, release } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

function safe(cmd: string): string | null {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));

interface DepInfo { name: string; resolved: string }
async function resolved(name: string): Promise<DepInfo> {
  try {
    const p = JSON.parse(await readFile(resolve(root, 'node_modules', name, 'package.json'), 'utf8'));
    return { name, resolved: p.version };
  } catch {
    return { name, resolved: '(not installed)' };
  }
}

const deps = await Promise.all([
  ...Object.keys(pkg.dependencies ?? {}),
  ...Object.keys(pkg.devDependencies ?? {}),
].map(resolved));

const cpuInfo = cpus();
const env = {
  generatedAt: new Date().toISOString(),
  os: { platform: platform(), release: release(), arch: arch() },
  cpu: {
    model: cpuInfo[0]?.model ?? 'unknown',
    cores: cpuInfo.length,
    speedMHz: cpuInfo[0]?.speed ?? null,
    macModel: safe('sysctl -n machdep.cpu.brand_string'),
    physicalCores: Number(safe('sysctl -n hw.physicalcpu') ?? 0) || null,
    logicalCores: Number(safe('sysctl -n hw.logicalcpu') ?? 0) || null,
  },
  memBytes: totalmem(),
  runtime: {
    bun: safe('bun --version'),
    node: safe('node --version'),
  },
  dependencies: deps,
};

await writeFile(resolve(root, 'results/env.json'), JSON.stringify(env, null, 2));
console.log('Wrote results/env.json');
console.log(JSON.stringify(env, null, 2));
