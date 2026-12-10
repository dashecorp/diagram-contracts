#!/usr/bin/env node
// The kit's version and the SHA-256 of its tree. Every wall keeps a copy of
// the kit at brain-site/ with a brain-site/kit.lock, and its CI checks the copy against the lock before every build.
// A change to the kit reaches a wall only by a pull request in that wall that updates both.
//
// The tree hash covers every file of the kit folder except the wall's own files (WALL_FILES: folders.json,
// site.json, kit.lock). It is the SHA-256 of one line per file, sorted by path: "<path> <SHA-256 of its bytes>\n",
// with CRLF read as LF, so a checkout's line endings do not change it. A symbolic link, or a file the kit does not
// know how to read as text, fails it.
//
//   node kit/site/lib/kit-lock.mjs print <kit folder>               prints the lock: {"kit": "...", "version", "sha256"}
//   node kit/site/lib/kit-lock.mjs manifest <kit folder>            prints a sha256sum manifest of the kit's files
//   node kit/site/lib/kit-lock.mjs check <kit folder> <kit.lock>    exit 0 when the copy matches the lock, else 1
// print and manifest run on the kit itself, which never holds a wall's file. A copy is never checked by its own
// checker: a wall checks it with sha256sum -c and the manifest it keeps outside the copy (README, "What a wall
// keeps"); this repository with pipeline/site-lock.mjs and the same manifest.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT_NAME = 'brain-site-kit';
// The files of a wall, never part of the kit's hash.
export const WALL_FILES = ['folders.json', 'site.json', 'kit.lock'];
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// The kit's files, as paths with "/", sorted; refuses a link or a special file.
export function kitFiles(dir) {
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const rel = relative(dir, full).split(sep).join('/');
      const st = lstatSync(full);
      if (st.isSymbolicLink()) throw new Error(`${rel} is a symbolic link; a kit holds files only`);
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) { if (!WALL_FILES.includes(rel)) files.push(rel); }
      else throw new Error(`${rel} is not a file or folder`);
    }
  };
  walk(dir);
  return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

// The SHA-256 of the kit's tree.
export function treeHash(dir) {
  const lines = kitFiles(dir).map((rel) => {
    const text = readFileSync(join(dir, ...rel.split('/'))).toString('latin1').replace(/\r\n/g, '\n');
    return `${rel} ${sha256(Buffer.from(text, 'latin1'))}\n`;
  });
  return sha256(lines.join(''));
}

// The kit itself holds no file of a wall: a site.json, folders.json or kit.lock at its top is refused.
export function assertKitSource(dir) {
  const found = readdirSync(dir).filter((name) => WALL_FILES.includes(name));
  if (found.length) throw new Error(`the kit holds ${found.join(', ')}, which belong to a wall, never to the kit`);
}

// A manifest of the kit's files for sha256sum -c: "<SHA-256>  <path>" per line, sorted by path, of the bytes as they
// are (keep the copy's line endings LF, with a .gitattributes of "* -text" or the like).
export function manifestOf(dir) {
  return kitFiles(dir).map((rel) => `${sha256(readFileSync(join(dir, ...rel.split('/'))))}  ${rel}\n`).join('');
}

// The lock of a kit folder: its name, its version (kit.json) and its tree hash.
export function lockOf(dir) {
  const meta = JSON.parse(readFileSync(join(dir, 'kit.json'), 'utf8'));
  if (meta.name !== KIT_NAME || typeof meta.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(meta.version)) {
    throw new Error(`kit.json must name ${KIT_NAME} and a version such as 1.0.0`);
  }
  return { kit: KIT_NAME, version: meta.version, sha256: treeHash(dir) };
}

// The problems of a copy against its lock; none when they match.
export function checkLock(dir, lock) {
  const problems = [];
  let got;
  try { got = lockOf(dir); } catch (e) { return [e.message]; }
  if (lock?.kit !== KIT_NAME) problems.push(`the lock names ${JSON.stringify(lock?.kit)}, not ${KIT_NAME}`);
  if (lock?.version !== got.version) problems.push(`the lock is for version ${lock?.version}; the copy is ${got.version}`);
  if (lock?.sha256 !== got.sha256) problems.push(`the copy's tree is ${got.sha256}; the lock pins ${lock?.sha256}: the kit was changed outside a kit update`);
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, dir, lockFile] = process.argv.slice(2);
  try {
    if (command === 'print' && dir) {
      assertKitSource(resolve(dir));
      process.stdout.write(`${JSON.stringify(lockOf(resolve(dir)), null, 2)}\n`);
    } else if (command === 'manifest' && dir) {
      assertKitSource(resolve(dir));
      process.stdout.write(manifestOf(resolve(dir)));
    } else if (command === 'check' && dir && lockFile) {
      const problems = checkLock(resolve(dir), JSON.parse(readFileSync(lockFile, 'utf8')));
      if (problems.length) { console.error(`kit-lock: the copy does not match its lock:\n${problems.map((p) => `- ${p}`).join('\n')}`); process.exit(1); }
      const { version, sha256: hash } = lockOf(resolve(dir));
      console.log(`kit-lock: ${KIT_NAME} ${version}, tree ${hash}: matches ${lockFile}`);
    } else {
      console.error('Usage: node kit/site/lib/kit-lock.mjs print <kit folder> | manifest <kit folder> | check <kit folder> <kit.lock>');
      process.exit(2);
    }
  } catch (e) { console.error(`kit-lock: ${e.message}`); process.exit(1); }
}
