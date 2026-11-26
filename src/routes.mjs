export const methods = new Set([
  'GET',
  'PUT',
  'POST',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);
export const cleanPath = (url) =>
  typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')
    ? url.split(/[?#]/)[0].replace(/\/$/, '') || '/'
    : null;
const captureGroups = new Map([
  ['([\\w-]+)', ':value([\\w-]+)'],
  ['([\\w]+)', ':value(\\w+)'],
  ['(\\w+)', ':value(\\w+)'],
  ['([^/]+)', ':value'],
  ['([^\\/]+)', ':value'],
  ['(\\d+)', ':value(\\d+)'],
  ['([0-9]+)', ':value(\\d+)'],
]);

// Only translate complete segments. No regex supplied by a scanned repo runs here.
export function regexRoute(pattern) {
  if (
    !pattern.startsWith('^') ||
    !pattern.endsWith('$') ||
    pattern.includes('\u0001')
  )
    return null;
  let body = pattern.slice(1, -1);
  const constraints = [];
  for (const [fragment, constraint] of captureGroups) {
    if (!body.includes(fragment)) continue;
    const index = constraints.push(constraint) - 1;
    body = body.replaceAll(fragment, '\u0001' + index);
  }
  body = body.replaceAll('\\/', '/');
  if (!body.startsWith('/')) return null;
  const parts = [];
  for (const segment of body.slice(1).split('/')) {
    if (/^\u0001\d+$/.test(segment))
      parts.push(constraints[Number(segment.slice(1))]);
    else if (/^(?:[\w~%-]|\\\.)*$/.test(segment))
      parts.push(segment.replaceAll('\\.', '.'));
    else return null;
  }
  return cleanPath('/' + parts.join('/'));
}

export function matchPath(pattern, requested, concrete = false) {
  if (!pattern || !requested) return false;
  const a = pattern.split('/');
  const b = requested.split('/');
  if (a.length !== b.length) return false;
  return a.every((part, i) => {
    if (part === b[i]) return true;
    const value = b[i];
    if (!value) return false;
    const template = !concrete && /^:[\w-]+$/.test(value);
    if (part === ':value(\\d+)') return template || /^\d+$/.test(value);
    if (part === ':value(\\w+)') return template || /^\w+$/.test(value);
    if (part === ':value([\\w-]+)') return template || /^[\w-]+$/.test(value);
    return /^:[\w-]+$/.test(part);
  });
}

export function nextRoute(file) {
  const m = file.match(
    /(?:^|\/)(?:src\/)?app\/(api\/.+?\/|api\/)route\.[cm]?[jt]sx?$/,
  );
  if (!m) return null;
  const chunks = m[1].split('/').filter((s) => s && !/^\(.+\)$/.test(s));
  // Catch-all, parallel and intercepting segments need additional routing context.
  if (chunks.some((s) => /\.\.\.|^@|^\(/.test(s))) return null;
  return '/' + chunks.map((s) => s.replace(/^\[([\w-]+)\]$/, ':$1')).join('/');
}
