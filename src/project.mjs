import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const omit = new Set([
  'node_modules',
  'vendor',
  'dist',
  'build',
  'coverage',
  'out',
  'target',
  'bower_components',
  '__snapshots__',
]);
const supported = /\.(?:[cm]?[jt]sx?|html?)$/i;
export const isTest = (file) =>
  /(?:^|\/)(?:tests?|__tests__|__mocks__|fixtures|qa|e2e)(?:\/|$)|\.(?:test|spec)\.[^/]+$/i.test(
    file,
  );
const maxFileBytes = 1024 * 1024;
function readmeIntro(text = '') {
  for (const line of text.split(/\r?\n/).slice(0, 30)) {
    const trimmed = line.trim();
    if (!trimmed || /^[#<!\[|>]/.test(trimmed) || /^[-=*]+$/.test(trimmed))
      continue;
    if (/^```|^~~~|^[-*+]\s/.test(trimmed)) break;
    if (/^\p{L}/u.test(trimmed))
      return trimmed.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  }
  return '';
}

function git(root, args) {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
  } catch {
    return null;
  }
}

function accepted(file) {
  return (
    !file.split('/').some((part) => part.startsWith('.') || omit.has(part)) &&
    (supported.test(file) ||
      file === 'package.json' ||
      /^readme(?:\.md)?$/i.test(file)) &&
    !/\.min\.[cm]?js$|\.d\.[cm]?ts$/i.test(file)
  );
}

function walk(root, prefix = '') {
  const list = [];
  for (const e of fs.readdirSync(path.join(root, prefix), {
    withFileTypes: true,
  })) {
    if (e.name.startsWith('.') || omit.has(e.name) || e.isSymbolicLink())
      continue;
    const file = prefix + e.name;
    if (e.isDirectory()) list.push(...walk(root, file + '/'));
    else if (e.isFile() && accepted(file)) list.push(file);
  }
  return list;
}

export function inspectProject(input) {
  const root = fs.realpathSync(input);
  if (!fs.statSync(root).isDirectory())
    throw new Error('Choose a directory to scan.');
  const top = git(root, ['rev-parse', '--show-toplevel'])?.trim();
  const fromGit = top
    ? git(root, [
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        '.',
      ])
    : null;
  const listed =
    fromGit === null ? walk(root) : fromGit.split('\0').filter(accepted);
  const files = new Map();
  const warnings = [];
  for (const name of [...new Set(listed)].sort()) {
    if (!name) continue;
    const full = path.join(root, name);
    const info = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!info?.isFile() || fs.realpathSync(full) !== full) continue;
    if (info.size > maxFileBytes) {
      warnings.push(name + ' exceeds the 1 MiB source-file limit.');
      continue;
    }
    const text = fs.readFileSync(full, 'utf8');
    if (
      text.startsWith('<!doctype html><!-- follow-the-feature report -->') ||
      text.includes('\0')
    )
      continue;
    const hash = createHash('sha1').update(text).digest('hex').slice(0, 12);
    files.set(name, {
      name,
      text,
      hash,
      lines: text.split('\n').length,
      test: isTest(name),
    });
  }
  let pkg = {};
  if (files.has('package.json')) {
    try {
      pkg = JSON.parse(files.get('package.json').text) || {};
    } catch {
      warnings.push('Could not read package.json as JSON.');
    }
  }
  const scriptKeys = Object.keys(pkg.scripts ?? {});
  const revision = top
    ? (git(root, ['rev-parse', '--verify', 'HEAD'])?.trim() ?? null)
    : null;
  const changes = top ? git(root, ['status', '--porcelain', '--', '.']) : null;
  const name = typeof pkg.name === 'string' ? pkg.name : path.basename(root);
  const readme = [...files.keys()].find((n) => /^readme(?:\.md)?$/i.test(n));
  const description =
    (typeof pkg.description === 'string' && pkg.description.trim()) ||
    readmeIntro(files.get(readme)?.text);
  const entryFiles = [];
  for (const item of [
    typeof pkg.bin === 'object' && pkg.bin ? Object.values(pkg.bin) : [pkg.bin],
    [pkg.main],
  ].flat()) {
    if (typeof item === 'string' && files.has(item.replace(/^\.\//, '')))
      entryFiles.push(item.replace(/^\.\//, ''));
  }
  for (const name of files.keys())
    if (/(^|\/)index\.html?$/i.test(name) && !isTest(name))
      entryFiles.push(name);
  for (const script of [pkg.scripts?.start, pkg.scripts?.dev]) {
    const entry =
      typeof script === 'string' &&
      script.match(
        /^(?:node|tsx|ts-node)\s+(?:\.\/)?([\w./-]+\.[cm]?[jt]s)(?:\s|$)/,
      );
    if (entry && files.has(entry[1])) entryFiles.push(entry[1]);
  }
  return {
    root,
    files,
    warnings,
    revision,
    dirty: changes === null ? null : Boolean(changes.trim()),
    rootIsGitTop: top === root,
    name,
    description: description.replace(/\s+/g, ' ').trim().slice(0, 450),
    scripts: scriptKeys.filter((key) =>
      ['dev', 'start', 'test', 'build', 'preview', 'demo'].includes(key),
    ),
    entries: [...new Set(entryFiles)],
    readme,
  };
}

export function localModule(from, specifier, files) {
  if (!specifier?.startsWith('.')) return null;
  const base = path.posix.normalize(
    path.posix.join(path.posix.dirname(from), specifier),
  );
  const ext = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.mts', '.cjs', '.cts'];
  const candidates = [
    base,
    ...ext.map((e) => base + e),
    ...ext.map((e) => base + '/index' + e),
  ];
  if (/\.m?js$/.test(base))
    candidates.push(
      base.replace(/\.js$/, '.ts'),
      base.replace(/\.js$/, '.tsx'),
      base.replace(/\.mjs$/, '.mts'),
    );
  return candidates.find((p) => files.has(p)) ?? null;
}
