import { inspectProject, localModule } from './project.mjs';
import { readJavaScript } from './javascript.mjs';
import { htmlControls } from './html.mjs';
import { readFloorplan, readCapture, observed } from './evidence.mjs';
import { matchPath } from './routes.mjs';

const distinct = (items, key) => [
  ...new Map(items.map((v) => [key(v), v])).values(),
];
const anchor = (a, type, label) => ({
  file: a.file,
  line: a.line,
  type,
  label,
});
const sameRoute = (r) => [r.file, r.line, r.method, r.pattern].join('|');
const sameEffect = (e) =>
  [e.file, e.line, e.kind, e.method, e.pattern, e.slot, e.op].join('|');
const human = (name) =>
  name
    ?.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function group(items, select) {
  const grouped = new Map();
  for (const item of items) {
    const k = select(item);
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(item);
  }
  return grouped;
}
function reachable(start, adj) {
  const paths = new Map();
  if (!start) return paths;
  const pending = [[start]],
    queued = new Set([start]);
  for (let i = 0; i < pending.length; i++) {
    const chain = pending[i],
      end = chain.at(-1);
    if (paths.has(end)) continue;
    paths.set(end, chain);
    if (chain.length < 9)
      for (const next of adj.get(end) ?? [])
        if (!queued.has(next)) {
          queued.add(next);
          pending.push([...chain, next]);
        }
  }
  return paths;
}

export function scan(root, options = {}) {
  const project = inspectProject(root);
  const html = [],
    facts = new Map(),
    symbols = new Map();
  const warnings = [...project.warnings];
  let skippedRequests = 0,
    parsed = 0;
  for (const f of project.files.values()) {
    if (/\.html?$/i.test(f.name)) {
      if (!f.test) html.push(htmlControls(f.name, f.text));
      continue;
    }
    if (!/\.[cm]?[jt]sx?$/i.test(f.name)) continue;
    try {
      const data = readJavaScript(f.name, f.text, f.test);
      facts.set(f.name, data);
      parsed++;
      if (!f.test) {
        skippedRequests += data.skippedRequests;
        for (const [k, v] of data.symbols) symbols.set(k, v);
      }
    } catch (e) {
      if (!e.code?.startsWith('BABEL_PARSER_') && !(e instanceof SyntaxError))
        throw e;
      warnings.push(
        'Parse skipped: ' +
          f.name +
          (e.loc?.line ? ' at line ' + e.loc.line : '') +
          '.',
      );
    }
  }
  function resolve(ref, seen = new Set()) {
    if (!ref) return null;
    if (ref.key) return symbols.has(ref.key) ? ref.key : null;
    const file = localModule(ref.from, ref.module, project.files),
      mark = file + '|' + ref.name;
    if (!file || seen.has(mark)) return null;
    seen.add(mark);
    return resolve(facts.get(file)?.exports.get(ref.name), seen);
  }
  const rows = [...facts]
    .filter(([name]) => !project.files.get(name).test)
    .map(([, f]) => f);
  const edges = new Map();
  for (const r of rows)
    for (const c of r.calls) {
      const target = resolve(c.target);
      if (target) {
        if (!edges.has(c.owner)) edges.set(c.owner, new Set());
        edges.get(c.owner).add(target);
      }
    }
  // Prop-based calls are followed when every visible binding names the same implementation.
  const supplies = new Map(),
    spreadComponents = new Set();
  const instances = group(
    rows
      .flatMap((row) => row.components.map((c) => resolve(c)))
      .filter(Boolean),
    (c) => c,
  );
  for (const row of rows)
    for (const p of row.props) {
      const component = resolve(p.component);
      if (!component) continue;
      if (p.spread) {
        spreadComponents.add(component);
        continue;
      }
      const k = component + '#prop#' + p.name;
      if (!supplies.has(k)) supplies.set(k, []);
      supplies.get(k).push({ ...p, component, targetKey: resolve(p.target) });
    }
  for (const [k, bindings] of supplies) {
    const component = bindings[0].component;
    if (
      !symbols.has(k) ||
      spreadComponents.has(component) ||
      bindings.length !== instances.get(component)?.length
    )
      continue;
    const targets = new Set(bindings.map((p) => p.targetKey));
    if (targets.size !== 1 || targets.has(null)) continue;
    const b = bindings[0];
    if (bindings.length > 1) {
      edges.set(k, new Set([b.targetKey]));
      continue;
    }
    symbols.set(b.key, {
      file: b.file,
      line: b.line,
      key: b.key,
      name: '<' + b.tag + '> supplies ' + b.name,
      type: 'Prop supplied',
    });
    edges.set(k, new Set([b.key]));
    edges.set(b.key, new Set([b.targetKey]));
  }
  const floor = readFloorplan(options.floorplan, project.files);
  const capture = readCapture(options.har, options.origin);
  const routes = distinct(
    [...(floor?.routes ?? []), ...rows.flatMap((f) => f.routes)],
    sameRoute,
  );
  const effects = distinct(
    [...(floor?.effects ?? []), ...rows.flatMap((f) => f.effects)],
    sameEffect,
  );
  const byOwner = group(effects, (e) => e.owner);
  const testRefs = distinct(
    [...facts.values()].flatMap((f) => f.tests),
    (t) => [t.file, t.line, t.pattern].join('|'),
  );
  const usedEffects = new Set(),
    usedRoutes = new Set(),
    actions = [];
  function matchingTests(pattern) {
    return distinct(
      testRefs
        .filter((t) => matchPath(pattern, t.pattern))
        .map((t) => anchor(t, 'Test reference', t.name)),
      (a) => a.file + ':' + a.line,
    ).slice(0, 6);
  }
  function attachRoute(r, steps) {
    usedRoutes.add(r);
    steps.push(anchor(r, 'Handler candidate', r.style));
    const fn = resolve(r.handler);
    if (!fn) return;
    const s = symbols.get(fn);
    if (s.file !== r.file || s.line !== r.line)
      steps.push(anchor(s, 'Handler implementation', s.name));
    const found = new Set();
    for (const [id, chain] of reachable(fn, edges))
      for (const write of byOwner.get(id) ?? []) {
        if (write.kind !== 'write' || found.has(sameEffect(write))) continue;
        found.add(sameEffect(write));
        for (const child of chain.slice(1)) {
          const fn = symbols.get(child);
          steps.push(anchor(fn, fn.type ?? 'Calls', fn.name));
        }
        steps.push(
          anchor(write, 'Possible state change', 'File operation ' + write.op),
        );
      }
  }
  function append(effect, label, pathSteps = [], entry = null) {
    const steps = [...pathSteps],
      http = effect.kind === 'http';
    if (http)
      steps.push(
        anchor(
          effect,
          effect.via === 'helper name'
            ? 'Request inferred from helper'
            : 'Request in source',
          effect.method + ' ' + effect.pattern + ' (' + effect.via + ')',
        ),
      );
    else
      steps.push(
        anchor(
          effect,
          'Browser storage',
          effect.store + '.' + effect.op + ' · ' + effect.slot,
        ),
      );
    const matches = http
      ? routes.filter(
          (r) =>
            r.method === effect.method && matchPath(r.pattern, effect.pattern),
        )
      : [];
    for (const r of matches) attachRoute(r, steps);
    const guessed = symbols.get(effect.owner)?.name;
    const fallback =
      guessed && guessed !== 'callback'
        ? human(guessed)
        : http
          ? effect.method + ' ' + effect.pattern
          : effect.store + ' ' + effect.op;
    actions.push({
      title: label || fallback,
      kind: effect.kind,
      entry: entry ?? effect.file,
      method: effect.method,
      pattern: effect.pattern,
      slot: effect.slot,
      op: effect.op,
      store: effect.store,
      ui: Boolean(label),
      routeCount: matches.length,
      steps: distinct(steps, (a) =>
        [a.file, a.line, a.type, a.label].join('|'),
      ),
      tests: http ? matchingTests(effect.pattern) : [],
      observed: http ? observed(capture, effect.method, effect.pattern) : null,
    });
    usedEffects.add(sameEffect(effect));
  }
  for (const c of rows.flatMap((f) => f.controls)) {
    let label = c.label,
      source = c;
    if (!label && c.id) {
      const matches = html
        .filter((h) => h.scripts.includes(c.file))
        .flatMap((h) => h.controls.filter((b) => b.id === c.id));
      if (matches.length === 1) {
        label = matches[0].text;
        source = matches[0];
      } else label = 'Control #' + c.id;
    }
    const first = resolve(c.target);
    const paths = reachable(first, edges);
    let linked = false;
    const startSteps = [anchor(source, c.type ?? 'Control', label)];
    if (source !== c) startSteps.push(anchor(c, 'Event binding', c.id));
    for (const [id, chain] of paths)
      for (const effect of byOwner.get(id) ?? []) {
        if (effect.kind === 'write') continue;
        linked = true;
        const steps = [...startSteps];
        for (const id of chain) {
          const fn = symbols.get(id);
          if (
            fn.name !== 'callback' ||
            fn.file !== c.file ||
            fn.line !== c.line
          )
            steps.push(anchor(fn, fn.type ?? 'Calls', fn.name));
        }
        append(effect, label, steps, c.file);
      }
    if (!linked) {
      const handler = symbols.get(first);
      if (handler)
        startSteps.push(
          anchor(handler, handler.type ?? 'Event handler', handler.name),
        );
      actions.push({
        title: label,
        kind: 'control',
        ui: true,
        entry: c.file,
        routeCount: 0,
        steps: startSteps,
        tests: [],
        observed: null,
      });
    }
  }
  for (const effect of effects) {
    if (effect.kind === 'write' || usedEffects.has(sameEffect(effect)))
      continue;
    const fn = symbols.get(effect.owner);
    append(effect, null, fn ? [anchor(fn, 'Caller', fn.name)] : []);
  }
  for (const r of routes) {
    if (usedRoutes.has(r)) continue;
    const steps = [];
    attachRoute(r, steps);
    actions.push({
      title: r.method + ' ' + r.pattern,
      kind: 'route',
      ui: false,
      entry: r.file,
      method: r.method,
      pattern: r.pattern,
      routeCount: 1,
      steps,
      tests: matchingTests(r.pattern),
      observed: observed(capture, r.method, r.pattern),
    });
  }
  const ordered = distinct(actions, (a) =>
    [
      a.title,
      a.kind,
      a.method,
      a.pattern,
      a.slot,
      a.entry,
      a.steps.map((s) => s.file + ':' + s.line).join('>'),
    ].join('|'),
  ).sort(
    (a, b) =>
      Number(b.ui) - Number(a.ui) ||
      Number(a.kind === 'control') - Number(b.kind === 'control') ||
      compare(a.title, b.title) ||
      compare(a.entry, b.entry),
  );
  const dirs = group(
    [...project.files.keys()].filter((n) =>
      /\.[cm]?[jt]sx?$|\.html?$/i.test(n),
    ),
    (n) => (n.includes('/') ? n.split('/')[0] + '/' : './'),
  );
  if (options.snippets !== false) {
    const lines = new Map();
    for (const action of ordered)
      for (const step of [...action.steps, ...action.tests]) {
        if (!lines.has(step.file))
          lines.set(step.file, project.files.get(step.file).text.split('\n'));
        const source = lines.get(step.file),
          first = Math.max(1, step.line - 1),
          last = Math.min(source.length, step.line + 1);
        step.snippet = source.slice(first - 1, last).map((line, i) => ({
          line: first + i,
          code: line.length > 200 ? line.slice(0, 199) + '…' : line,
        }));
      }
  }
  return {
    schema: 'follow-the-feature/1',
    name: project.name,
    revision: project.revision,
    dirty: project.dirty,
    rootIsGitTop: project.rootIsGitTop,
    description: project.description,
    readme: project.readme,
    entries: project.entries,
    scripts: project.scripts,
    folders: [...dirs]
      .map(([name, files]) => ({ name, count: files.length }))
      .sort((a, b) => b.count - a.count || compare(a.name, b.name)),
    coverage: {
      parsed,
      html: html.length,
      skippedRequests,
      routes: routes.length,
      hasCapture: capture !== null,
      floorplan: floor
        ? {
            routes: floor.routes.length,
            calls: floor.effects.length,
            skipped: floor.skipped,
          }
        : null,
    },
    warnings,
    actions: ordered,
  };
}

export function actionSearchText(action) {
  return [
    action.title,
    action.method,
    action.pattern,
    action.slot,
    action.entry,
    ...action.steps.map((step) => step.file + ' ' + step.label),
  ]
    .filter(Boolean)
    .join('\n')
    .toLowerCase();
}

export function selectActions(report, query) {
  if (!query) return report;
  const lower = query.toLowerCase();
  return {
    ...report,
    actions: report.actions.filter((action) =>
      actionSearchText(action).includes(lower),
    ),
  };
}
