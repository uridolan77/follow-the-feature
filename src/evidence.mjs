import fs from 'node:fs';
import { cleanPath, methods, matchPath } from './routes.mjs';

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error('Could not read ' + file + ' as JSON. ' + error.message);
  }
}
export function readCapture(file, origin) {
  if (!file) return null;
  const entries = readJson(file)?.log?.entries;
  if (!Array.isArray(entries))
    throw new Error('A HAR file needs a log.entries array.');
  const requests = [];
  for (const e of entries) {
    let url;
    try {
      url = new URL(e?.request?.url);
    } catch {
      continue;
    }
    if (!['http:', 'https:'].includes(url.protocol)) continue;
    const method = e.request.method,
      status = e.response?.status;
    if (
      !methods.has(method) ||
      !Number.isInteger(status) ||
      status < 0 ||
      status > 599
    )
      continue;
    requests.push({
      origin: url.origin,
      path: cleanPath(url.pathname),
      method,
      status,
    });
  }
  const origins = new Set(requests.map((x) => x.origin));
  if (!origin && origins.size > 1)
    throw new Error(
      'This HAR contains several origins. Use --origin with the application origin to match its requests.',
    );
  const chosen = origin ? new URL(origin).origin : [...origins][0];
  if (origin && requests.length && !origins.has(chosen))
    throw new Error('The selected origin has no requests in this HAR.');
  return requests
    .filter((x) => x.origin === chosen)
    .map(({ path, method, status }) => ({ path, method, status }));
}
export function observed(capture, method, pattern) {
  if (capture === null) return null;
  const counts = {};
  for (const r of capture)
    if (r.method === method && matchPath(pattern, r.path, true))
      counts[r.status] = (counts[r.status] ?? 0) + 1;
  return counts;
}

export function readFloorplan(file, files) {
  if (!file) return null;
  const data = readJson(file);
  if (
    data?.version !== 1 ||
    !Array.isArray(data.files) ||
    !Array.isArray(data.routes) ||
    !Array.isArray(data.http)
  ) {
    throw new Error(
      'Expected a Floorplan v1 scan.json with files, routes and http arrays.',
    );
  }
  const present = new Set(
    data.files
      .filter(
        (f) => typeof f?.h === 'string' && files.get(f.path)?.hash === f.h,
      )
      .map((f) => f.path),
  );
  let skipped = 0;
  const valid = (name, line) =>
    present.has(name) &&
    Number.isInteger(line) &&
    line > 0 &&
    line <= files.get(name).lines &&
    !files.get(name).test;
  const routes = [],
    effects = [];
  for (const r of data.routes) {
    const pattern = cleanPath(r?.path);
    if (pattern && methods.has(r.method) && valid(r.file, r.line))
      routes.push({
        file: r.file,
        line: r.line,
        method: r.method,
        pattern,
        style: 'Floorplan source index',
        handler: null,
      });
    else skipped++;
  }
  for (const h of data.http) {
    const pattern = cleanPath(h?.call ?? h?.path);
    if (
      pattern &&
      methods.has(h.method) &&
      valid(h.from, h.line) &&
      valid(h.to, h.routeLine)
    ) {
      effects.push({
        kind: 'http',
        file: h.from,
        line: h.line,
        owner: null,
        method: h.method,
        pattern,
        via: 'Floorplan source index',
      });
    } else skipped++;
  }
  return { routes, effects, skipped };
}
