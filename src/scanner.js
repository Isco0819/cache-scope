import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { detectInTsJs } from './detectors/ts-detector.js';
import { detectInPython } from './detectors/py-detector.js';

const SKIP_DIRS = new Set(['node_modules', '.git', '__pycache__', 'dist', 'build', '.next', '.turbo', 'coverage']);
const TS_JS_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

async function collect(dir, tsFiles, pyFiles) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      await collect(full, tsFiles, pyFiles);
    } else if (e.isFile()) {
      const ext = path.extname(e.name).toLowerCase();
      if (TS_JS_EXTS.has(ext) && !e.name.endsWith('.d.ts')) tsFiles.push(full);
      else if (ext === '.py') pyFiles.push(full);
    }
  }
}

export async function scan(rootPath) {
  const tsFiles = [];
  const pyFiles = [];
  await collect(rootPath, tsFiles, pyFiles);

  const findings = [];

  for (const f of tsFiles) {
    try { findings.push(...detectInTsJs(f)); } catch { /* skip unparseable */ }
  }
  for (const f of pyFiles) {
    try { findings.push(...(await detectInPython(f))); } catch { /* skip */ }
  }

  const byRule = {};
  for (const f of findings) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;

  return {
    root: rootPath,
    scanned: { tsJs: tsFiles.length, python: pyFiles.length },
    findings,
    summary: { total: findings.length, byRule },
  };
}

export async function scanFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (TS_JS_EXTS.has(ext)) return detectInTsJs(filePath);
  if (ext === '.py') return detectInPython(filePath);
  return [];
}
