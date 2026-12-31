#!/usr/bin/env node
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { analyze, shouldRead, fits, LEVELS } from '../site/engine.js';

const root = process.argv[2] ?? '.';
if (root.startsWith('-')) {
  console.log('Usage: bandcheck [app folder]\nExit codes: 0 = asks for the age signal, 1 = missing or needs a fix, 2 = could not check');
  process.exit(root === '-h' || root === '--help' ? 0 : 2);
}

const files = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const path = relative(root, full).split(sep).join('/');
    // The probe file asks the engine whether anything inside this folder could count.
    if (entry.isDirectory()) { if (shouldRead(`${path}/probe.kt`)) await walk(full); }
    else if (entry.isFile() && shouldRead(path) && fits(path, (await stat(full)).size)) files.push({ path, text: await readFile(full, 'utf8') });
  }
}

let result;
try {
  await walk(root);
  result = analyze(files);
} catch (error) {
  console.error(`Could not read ${root}: ${error.message}`);
  process.exit(2);
}

const { platforms, findings } = result;
if (!platforms.length) {
  console.error('No iOS or Android app found here. Point bandcheck at the folder that holds your app project.');
  process.exit(2);
}
for (const f of findings) {
  console.log(`${LEVELS[f.level].padEnd(8)} ${f.platform.padEnd(8)} ${f.title}${f.file ? `  ${f.file}:${f.line}` : ''}`);
  console.log(`${' '.repeat(18)}${f.fix}\n${' '.repeat(18)}${f.source}`);
}
console.log('\nThis scan is not legal advice. It reads code; it does not run your app.');
process.exit(findings.some((f) => f.level === 'missing' || f.level === 'fix') ? 1 : 0);
