import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { scan, selectActions } from '../src/scan.mjs';
import { regexRoute, matchPath } from '../src/routes.mjs';
import { codeTour, html, markdown } from '../src/report.mjs';

const pkg = fileURLToPath(new URL('../', import.meta.url));
const demo = path.join(pkg, 'examples/pocket-list');
const har = path.join(pkg, 'examples/evidence/pocket-list.har');
test('the checked-in walkthroughs match the current demo source and capture', () => {
  const examples = path.join(pkg, 'examples');
  const report = { ...scan(demo, { har }), bundledExample: true };
  assert.equal(
    markdown(report, demo, examples),
    fs.readFileSync(path.join(examples, 'TOUR.md'), 'utf8'),
  );
  assert.equal(
    html(report),
    fs.readFileSync(path.join(examples, 'DEMO.html'), 'utf8'),
  );
  assert.deepEqual(
    codeTour(selectActions(report, 'Archive item')),
    JSON.parse(fs.readFileSync(path.join(demo, '.tours/archive.tour'), 'utf8')),
  );
});
function fixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-path-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    const f = path.join(root, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }
  return root;
}
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
const getArchive = (r) =>
  r.actions.find((a) => a.title === 'Archive item' && a.method === 'POST');

test('HTML control crosses an ESM alias, HTTP table, handler and filesystem import', () => {
  const s = scan(demo, { har });
  const a = getArchive(s);
  assert.ok(a);
  assert.equal(a.routeCount, 1);
  assert.deepEqual(a.observed, { 200: 1 });
  assert.ok(
    a.steps.some((x) => x.file === 'requests.js' && x.label === 'archiveItem'),
  );
  assert.equal(a.steps.at(-1).file, 'store.mjs');
  assert.match(a.steps.at(-1).label, /writeFile/);
  assert.ok(a.tests.some((t) => t.file === 'app.test.mjs'));
  for (const p of a.steps) assert.ok(p.snippet.some((l) => l.line === p.line));
  const local = s.actions.find((a) => a.title === 'Compact view');
  assert.equal(local.store, 'localStorage');
  assert.equal(local.observed, null);
  assert.equal(local.method, undefined);
  assert.deepEqual(
    new Set(
      s.actions.filter((p) => p.title === 'Archive item').map((p) => p.method),
    ),
    new Set(['GET', 'POST']),
  );
});

test('actual source and caller are distinct from missing capture and unresolved handler', (t) => {
  const root = fixture(t, {
    'a.js': "export const go=()=>fetch('/api/ready')",
  });
  const a = scan(root).actions[0];
  assert.equal(a.observed, null);
  assert.equal(a.routeCount, 0);
  assert.match(markdown(scan(root), root), /unresolved/);
});
test('typed TSX handler resolves a named imported function and Next.js dynamic API route', (t) => {
  const root = fixture(t, {
    'ui.tsx':
      "import { archive as send } from './service.js'; export function View(){return <button aria-label='Archive' onClick={()=>send('a')}>Archive</button>}",
    'service.ts':
      "export function archive(id:string){return fetch('/api/items/'+encodeURIComponent(id),{method:'DELETE'})}",
    'src/app/api/items/[id]/route.ts':
      'export async function DELETE(r: Request){return new Response(null,{status:204});}',
  });
  const s = scan(root),
    a = s.actions[0];
  assert.equal(s.warnings.length, 0);
  assert.equal(a.title, 'Archive');
  assert.equal(a.routeCount, 1);
  assert.ok(
    a.steps.some(
      (p) => p.file.includes('[id]') && p.type === 'Handler candidate',
    ),
  );
});
test('direct props and prop forwarding in locally imported React components link a control to a concrete callback', (t) => {
  const root = fixture(t, {
    'panel.tsx':
      "function Leaf({onSave: push}){function click(){push()} return <button onClick={click}>{true?'Saving':'Save'}</button>} export default function Panel({commit}){return <Leaf onSave={commit}/>}",
    'app.tsx':
      "import View from './panel'; function save(){return fetch('/api/save',{method:'POST'})} export function Page(){return <View commit={save}/>}",
  });
  const a = scan(root).actions.find((a) => a.ui);
  assert.ok(a);
  assert.match(a.title, /Save/);
  assert.equal(a.pattern, '/api/save');
  assert.equal(a.steps.filter((x) => x.type === 'Prop supplied').length, 2);
});
test('divergent callback props and spread props remain ambiguous', (t) => {
  const root = fixture(t, {
    'app.tsx':
      "function Button({commit}){return <button onClick={commit}>Run</button>} function a(){return fetch('/a')} function b(){return fetch('/b')} export function Page(q){return <><Button commit={a}/><Button commit={b}/><Button {...q}/></>}",
  });
  const s = scan(root);
  assert.equal(s.actions.filter((a) => a.ui && a.method).length, 0);
  assert.equal(s.actions.filter((a) => a.method).length, 2);
  assert.equal(s.actions.find((a) => a.title === 'Run').kind, 'control');
});
test('a missing callback prop leaves the control unresolved and duplicate equivalent sites do not invent a single caller', (t) => {
  const file =
    'function B({run}){return <button onClick={run}>Save</button>} function a(){fetch("/api/save")}';
  const root = fixture(t, {
    'app.tsx': file + ' function Page(){return <><B run={a}/><B/></>}',
  });
  assert.equal(
    scan(root).actions.find((a) => a.title === 'Save').kind,
    'control',
  );
  fs.writeFileSync(
    path.join(root, 'app.tsx'),
    file + ' function Page(){return <><B run={a}/><B run={a}/></>}',
  );
  const a = scan(root).actions.find((a) => a.title === 'Save');
  assert.equal(a.pattern, '/api/save');
  assert.ok(!a.steps.some((s) => s.type === 'Prop supplied'));
});
test('regex route translation retains parameter restrictions and rejects wildcard punctuation', () => {
  const route = regexRoute(String.raw`^\/books\/([\w-]+)\/(\d+)$`);
  assert.ok(matchPath(route, '/books/field-guide/45', true));
  assert.ok(!matchPath(route, '/books/field.guide/45', true));
  assert.ok(!matchPath(route, '/books/field-guide/four', true));
  assert.equal(regexRoute('^/file.json$'), null);
  assert.equal(regexRoute(String.raw`^/file\.json$`), '/file.json');
});
test('overview uses a README introduction and finds the start script entrypoint without running it', (t) => {
  const root = fixture(t, {
    'README.md':
      '# Realtime\n\nAn example using [WebRTC](https://example.org).\n',
    'package.json': '{"scripts":{"start":"node server.js"}}',
    'server.js': 'throw Error("example")',
  });
  const r = scan(root);
  assert.equal(r.description, 'An example using WebRTC.');
  assert.deepEqual(r.entries, ['server.js']);
});
test('recognizes a mounted local Express router, ignores an unmounted router and a Map', (t) => {
  const root = fixture(t, {
    'server.js':
      "import express,{Router} from 'express'; const app=express(), r=Router(), unused=Router(); app.use('/v1',r); r.get('/jobs',()=>{}); unused.get('/invisible',()=>{}); new Map().get('/bad',()=>{});",
  });
  const s = scan(root);
  assert.deepEqual(
    s.actions.map((a) => a.pattern),
    ['/v1/jobs'],
  );
});
test('dynamic method and arbitrary route expressions remain unresolved', (t) => {
  const root = fixture(t, {
    'a.js':
      "function go(opts){fetch('/api/x',opts);fetch('/api/y',{...opts});fetch('//other.example/p')} const table=[['GET',/^.*$/,()=>{}]];",
  });
  const s = scan(root);
  assert.equal(s.coverage.skippedRequests, 3);
  assert.equal(s.actions.length, 0);
  assert.equal(regexRoute('^.*$'), null);
});
test('multiple handler candidates are exposed as alternatives', (t) => {
  const root = fixture(t, {
    'a.js':
      "export const go=()=>fetch('/api/item'); const routes=[['GET','/api/item',()=>{}]];",
    'b.js': "const routes=[['GET','/api/item',()=>{}]];",
  });
  const s = scan(root);
  assert.equal(s.actions[0].routeCount, 2);
  assert.match(markdown(s, root), /possible handlers/);
});
test('HAR matching separates origins, ignores query data and retains error statuses', (t) => {
  const root = fixture(t, {
      'a.js': "export const go=()=>fetch('/api/ready')",
    }),
    file = path.join(root, 'data.har');
  const entry = (url, status) => ({
    request: {
      method: 'GET',
      url,
      headers: [{ name: 'Authorization', value: 'private-value' }],
    },
    response: { status, content: { text: 'secret-body' } },
  });
  fs.writeFileSync(
    file,
    JSON.stringify({
      log: {
        entries: [
          entry('https://a.test/api/ready?user=secret-query', 503),
          entry('https://b.test/api/ready', 200),
        ],
      },
    }),
  );
  assert.throws(() => scan(root, { har: file }), /several origins/);
  assert.throws(
    () => scan(root, { har: file, origin: 'https://c.test' }),
    /no requests/,
  );
  const s = scan(root, { har: file, origin: 'https://a.test' });
  assert.deepEqual(s.actions[0].observed, { 503: 1 });
  assert.doesNotMatch(
    JSON.stringify(s),
    /private-value|secret-body|secret-query|a\.test/,
  );
  assert.match(html(s), /HTTP 503/);
});
test('Floorplan records require a current source hash on both ends of a link', (t) => {
  const client = "externalClient('/service');",
    server = 'start();',
    root = fixture(t, { 'app.js': client, 'api.js': server });
  const idx = {
    version: 1,
    files: [
      { path: 'app.js', h: hash(client) },
      { path: 'api.js', h: hash(server) },
    ],
    routes: [{ method: 'PUT', path: '/service', file: 'api.js', line: 1 }],
    http: [
      {
        method: 'PUT',
        call: '/service',
        path: '/service',
        from: 'app.js',
        line: 1,
        to: 'api.js',
        routeLine: 1,
      },
    ],
  };
  const file = path.join(root, 'scan.json');
  fs.writeFileSync(file, JSON.stringify(idx));
  const report = scan(root, { floorplan: file });
  assert.equal(report.coverage.floorplan.calls, 1);
  assert.equal(report.actions[0].routeCount, 1);
  fs.writeFileSync(path.join(root, 'api.js'), 'changed();');
  const stale = scan(root, { floorplan: file });
  assert.equal(stale.actions.length, 0);
  assert.equal(stale.coverage.floorplan.skipped, 2);
});
test('Git ignores are respected and malformed source is counted without executing target code', (t) => {
  const root = fixture(t, {
    '.gitignore': 'ignored.js\n',
    'ignored.js': "fetch('/should-not-appear')",
    'bad.ts': 'export let :...',
    'run.js': "throw Error('The analyzer executed me');fetch('/visible');",
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  const s = scan(root);
  assert.equal(s.warnings.length, 1);
  assert.deepEqual(
    s.actions.map((x) => x.pattern),
    ['/visible'],
  );
});
test('CodeTour anchors exist and source-free exports omit excerpts', () => {
  const s = selectActions(scan(demo, { snippets: false }), 'compact');
  const tour = codeTour(s);
  assert.ok(tour.steps.length >= 3);
  for (const a of tour.steps) {
    const text = fs.readFileSync(path.join(demo, a.file), 'utf8');
    assert.ok(a.line >= 1 && a.line <= text.split('\n').length);
  }
  assert.ok(!JSON.stringify(s).includes('"snippet"'));
  assert.doesNotMatch(html(s), /<pre>/);
});
test('generated HTML escapes source and Markdown links are relative to the report', (t) => {
  const root = fixture(t, {
    'src/[a].js':
      "function run(){fetch('/api/test')} // </script><script>alert(1)</script>",
  });
  const s = scan(root);
  assert.doesNotMatch(html(s), /<script>alert\(1\)<\/script>/);
  assert.ok(
    markdown(s, root, path.join(root, 'docs')).includes('../src/%5Ba%5D.js#L1'),
  );
});
