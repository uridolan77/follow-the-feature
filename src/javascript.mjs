import { parse } from '@babel/parser';
import traversePackage from '@babel/traverse';
import { cleanPath, methods, nextRoute, regexRoute } from './routes.mjs';
const traverse = traversePackage.default ?? traversePackage;
const prop = (n) => n?.name ?? n?.value;
const at = (file, p) => ({ file, line: p.node.loc.start.line });
const key = (file, p) => file + ':' + p.node.start;

function field(object, name) {
  if (!object?.isObjectExpression()) return null;
  const found = object
    .get('properties')
    .findLast(
      (p) =>
        p.isObjectProperty() && !p.node.computed && prop(p.node.key) === name,
    );
  return found?.get('value') ?? null;
}
function asFunction(p) {
  if (p?.isFunction()) return p;
  if (p?.isVariableDeclarator() && p.get('init').isFunction())
    return p.get('init');
  return null;
}
function symbolRef(p, file, depth = 0) {
  if (!p?.node || depth > 5) return null;
  if (p.isFunction()) return { key: key(file, p) };
  if (!p.isIdentifier() && !p.isJSXIdentifier()) return null;
  const binding = p.scope.getBinding(p.node.name);
  if (!binding?.constant) return null;
  const target = binding.path;
  if (
    binding.kind === 'param' &&
    target.isObjectPattern() &&
    binding.scope.path.isFunction() &&
    target.node === binding.scope.path.node.params[0]
  ) {
    const entry = target.node.properties.find(
      (n) =>
        n.type === 'ObjectProperty' &&
        !n.computed &&
        n.value.type === 'Identifier' &&
        n.value.name === p.node.name,
    );
    if (entry)
      return {
        key: key(file, binding.scope.path) + '#prop#' + prop(entry.key),
      };
  }
  const fn = asFunction(target);
  if (fn) return { key: key(file, fn) };
  if (target.isImportSpecifier() || target.isImportDefaultSpecifier()) {
    return {
      from: file,
      module: target.parent.source.value,
      name: target.isImportDefaultSpecifier()
        ? 'default'
        : prop(target.node.imported),
    };
  }
  return target.isVariableDeclarator()
    ? symbolRef(target.get('init'), file, depth + 1)
    : null;
}
function segment(p) {
  if (!p?.node) return null;
  if (p.isIdentifier()) return ':' + p.node.name;
  if (
    p.isMemberExpression() &&
    !p.node.computed &&
    p.get('property').isIdentifier()
  )
    return ':' + p.node.property.name;
  if (
    p.isCallExpression() &&
    p.get('callee').isIdentifier({ name: 'encodeURIComponent' })
  )
    return segment(p.get('arguments')[0]);
  return null;
}
function stringValue(p, placeholders = false, depth = 0) {
  if (!p?.node || depth > 8) return null;
  if (p.isStringLiteral()) return p.node.value;
  if (
    p.isTSAsExpression() ||
    p.isTSTypeAssertion() ||
    p.isTSNonNullExpression()
  )
    return stringValue(p.get('expression'), placeholders, depth + 1);
  if (p.isIdentifier()) {
    const b = p.scope.getBinding(p.node.name);
    if (
      b?.constant &&
      b.path.isVariableDeclarator() &&
      b.path.parent.kind === 'const'
    ) {
      const v = stringValue(b.path.get('init'), placeholders, depth + 1);
      if (v !== null) return v;
    }
    return placeholders ? segment(p) : null;
  }
  if (p.isTemplateLiteral()) {
    let s = p.node.quasis[0].value.cooked;
    for (const [i, e] of p.get('expressions').entries()) {
      const v = stringValue(e, placeholders, depth + 1);
      if (v === null) return null;
      s += v + p.node.quasis[i + 1].value.cooked;
    }
    return s;
  }
  if (p.isBinaryExpression({ operator: '+' })) {
    const l = stringValue(p.get('left'), placeholders, depth + 1),
      r = stringValue(p.get('right'), placeholders, depth + 1);
    return l === null || r === null ? null : l + r;
  }
  return placeholders ? segment(p) : null;
}
function fnName(p) {
  if (p.node.id?.name) return p.node.id.name;
  if (p.node.key) return String(prop(p.node.key) ?? 'method');
  if (p.parentPath?.isVariableDeclarator())
    return p.parent.id.name || 'function';
  if (p.parentPath?.isObjectProperty())
    return String(prop(p.parent.key) || 'callback');
  return 'callback';
}
function testName(p) {
  if (!p?.isCallExpression()) return null;
  const c = p.get('callee');
  const name = c.isIdentifier()
    ? c.node.name
    : c.isMemberExpression() && c.get('object').isIdentifier()
      ? c.node.object.name
      : null;
  if (!['it', 'test'].includes(name)) return null;
  return stringValue(p.get('arguments')[0]);
}
function domId(p, depth = 0) {
  if (!p?.node || depth > 3) return null;
  if (p.isIdentifier()) {
    const b = p.scope.getBinding(p.node.name);
    return b?.constant && b.path.isVariableDeclarator()
      ? domId(b.path.get('init'), depth + 1)
      : null;
  }
  if (!p.isCallExpression()) return null;
  const c = p.get('callee');
  if (
    !c.isMemberExpression() ||
    !c.get('object').isIdentifier({ name: 'document' }) ||
    c.scope.getBinding('document')
  )
    return null;
  const s = stringValue(p.get('arguments')[0]);
  if (!s) return null;
  if (prop(c.node.property) === 'getElementById') return s;
  return prop(c.node.property) === 'querySelector' && /^#[\w-]+$/.test(s)
    ? s.slice(1)
    : null;
}
function factory(p) {
  if (!p?.node) return null;
  const binding = p.isIdentifier() ? p.scope.getBinding(p.node.name) : null;
  if (binding?.path.parentPath?.isImportDeclaration()) {
    const from = binding.path.parent.source.value;
    if (from === 'express')
      return binding.path.isImportSpecifier() &&
        prop(binding.path.node.imported) === 'Router'
        ? 'router'
        : 'app';
    if (['hono', 'fastify'].includes(from)) return 'app';
  }
  if (
    p.isCallExpression() &&
    p.get('callee').isIdentifier({ name: 'require' })
  ) {
    return ['express', 'fastify', 'hono'].includes(
      stringValue(p.get('arguments')[0]),
    )
      ? 'app'
      : null;
  }
  if (
    p.isMemberExpression() &&
    prop(p.node.property) === 'Router' &&
    factory(p.get('object')) === 'app'
  )
    return 'router';
  return null;
}
function boundServer(p) {
  if (!p?.isIdentifier()) return null;
  const b = p.scope.getBinding(p.node.name);
  if (!b?.constant || !b.path.isVariableDeclarator()) return null;
  const init = b.path.get('init');
  if (!init.isCallExpression() && !init.isNewExpression()) return null;
  const type = factory(init.get('callee'));
  return type ? { type, id: b.path.node.start } : null;
}
function storageObject(p) {
  if (
    p.isIdentifier() &&
    !p.scope.getBinding(p.node.name) &&
    ['localStorage', 'sessionStorage'].includes(p.node.name)
  )
    return p.node.name;
  if (
    p.isMemberExpression() &&
    !p.node.computed &&
    ['window', 'globalThis'].includes(p.node.object.name) &&
    !p.scope.getBinding(p.node.object.name) &&
    ['localStorage', 'sessionStorage'].includes(prop(p.node.property))
  )
    return prop(p.node.property);
  return null;
}
function fsWrite(p) {
  const sinks = [
    'writeFile',
    'writeFileSync',
    'appendFile',
    'appendFileSync',
    'rename',
    'renameSync',
  ];
  if (p.isIdentifier()) {
    const b = p.scope.getBinding(p.node.name)?.path;
    if (
      b?.isImportSpecifier() &&
      /^(?:node:)?fs(?:\/promises)?$/.test(b.parent.source.value) &&
      sinks.includes(prop(b.node.imported))
    )
      return prop(b.node.imported);
  }
  if (
    p.isMemberExpression() &&
    p.get('object').isIdentifier() &&
    sinks.includes(prop(p.node.property))
  ) {
    const b = p.scope.getBinding(p.node.object.name)?.path;
    if (
      b?.parentPath.isImportDeclaration() &&
      /^(?:node:)?fs(?:\/promises)?$/.test(b.parent.source.value)
    )
      return prop(p.node.property);
  }
  return null;
}
function fetchMethod(options) {
  if (!options) return 'GET';
  if (options.isIdentifier()) {
    const b = options.scope.getBinding(options.node.name);
    if (!b?.constant || !b.path.isVariableDeclarator()) return null;
    options = b.path.get('init');
  }
  if (
    !options.isObjectExpression() ||
    options.node.properties.some(
      (p) => p.type !== 'ObjectProperty' || p.computed,
    )
  )
    return null;
  const m = field(options, 'method');
  return m ? stringValue(m)?.toUpperCase() : 'GET';
}
const locators = new Set([
  'onClick',
  'onSubmit',
  'onChange',
  'onPress',
  'onclick',
  'onsubmit',
  'onchange',
]);
function jsxText(n) {
  if (n.type === 'JSXText' || n.type === 'StringLiteral') return n.value;
  if (n.type === 'JSXExpressionContainer') {
    if (n.expression.type === 'StringLiteral') return n.expression.value;
    if (
      n.expression.type === 'ConditionalExpression' &&
      n.expression.alternate.type === 'StringLiteral' &&
      n.expression.consequent.type === 'StringLiteral'
    ) {
      return (
        n.expression.alternate.value + ' / ' + n.expression.consequent.value
      );
    }
  }
  return (n.children ?? []).map(jsxText).join(' ');
}
export function readJavaScript(file, text, test = false) {
  const ext = file.split('.').pop();
  const plugins = [];
  if (/^(?:[cm]?ts|tsx)$/.test(ext)) plugins.push('typescript');
  if (['jsx', 'tsx', 'js', 'mjs'].includes(ext)) plugins.push('jsx');
  const ast = parse(text, {
    sourceType: 'unambiguous',
    plugins,
    allowReturnOutsideFunction: true,
  });
  const facts = {
    symbols: new Map(),
    exports: new Map(),
    calls: [],
    effects: [],
    routes: [],
    controls: [],
    components: [],
    props: [],
    tests: [],
    skippedRequests: 0,
  };
  const mounts = new Map(),
    next = nextRoute(file);
  const owned = (p) => {
    const fn = p.getFunctionParent();
    return fn ? key(file, fn) : null;
  };
  const surface = (p, handler, label, id = null, type = 'Control') => {
    const target = symbolRef(handler, file);
    const text = label?.replace(/\s+/g, ' ').trim().slice(0, 90);
    if (target && (text || id))
      facts.controls.push({ ...at(file, p), target, type, label: text, id });
  };
  const route = (p, method, pattern, handler, style, router = null) => {
    if (method && methods.has(method) && pattern && handler?.node)
      facts.routes.push({
        ...at(file, p),
        method,
        pattern,
        handler: symbolRef(handler, file),
        style,
        router,
      });
  };
  traverse(ast, {
    Function(p) {
      facts.symbols.set(key(file, p), {
        ...at(file, p),
        key: key(file, p),
        name: fnName(p),
      });
      const params = p.get('params');
      if (params[0]?.isObjectPattern())
        for (const f of params[0].get('properties')) {
          if (
            !f.isObjectProperty() ||
            f.node.computed ||
            !f.get('value').isIdentifier()
          )
            continue;
          const k = key(file, p) + '#prop#' + prop(f.node.key);
          facts.symbols.set(k, {
            ...at(file, f),
            key: k,
            name: fnName(p) + '.' + prop(f.node.key),
            type: 'Component prop',
          });
        }
    },
    ExportNamedDeclaration(p) {
      const d = p.get('declaration');
      const declarations = d?.isVariableDeclaration()
        ? d.get('declarations')
        : [d];
      for (const item of declarations) {
        const fn = asFunction(item);
        const name = item?.node?.id?.name;
        if (fn && name) {
          facts.exports.set(name, { key: key(file, fn) });
          if (next && methods.has(name))
            route(item, name, next, fn, 'Next.js file route');
        }
      }
      if (!p.node.source)
        for (const s of p.get('specifiers')) {
          if (s.isExportSpecifier())
            facts.exports.set(
              prop(s.node.exported),
              symbolRef(s.get('local'), file),
            );
        }
    },
    ExportDefaultDeclaration(p) {
      facts.exports.set('default', symbolRef(p.get('declaration'), file));
    },
    JSXElement(p) {
      const opening = p.get('openingElement');
      const allAttrs = opening.get('attributes');
      const attrs = allAttrs.filter((a) => a.isJSXAttribute());
      const tag = opening.get('name'),
        custom = tag.isJSXIdentifier() && /^[A-Z]/.test(tag.node.name);
      if (custom) {
        const component = symbolRef(tag, file);
        if (component) {
          facts.components.push(component);
          if (allAttrs.some((a) => a.isJSXSpreadAttribute()))
            facts.props.push({ component, spread: true });
          for (const a of attrs) {
            const val = a.get('value'),
              name = prop(a.node.name);
            if (!name) continue;
            const target = val.isJSXExpressionContainer()
              ? symbolRef(val.get('expression'), file)
              : null;
            facts.props.push({
              ...at(file, a),
              component,
              name,
              target,
              key: key(file, a) + '#supply',
              tag: tag.node.name,
            });
          }
        }
      }
      const aria = attrs.find((a) => prop(a.node.name) === 'aria-label');
      const label =
        (aria && stringValue(aria.get('value'))) ||
        jsxText(p.node).replace(/\s+/g, ' ').trim();
      for (const a of attrs)
        if (
          locators.has(prop(a.node.name)) &&
          a.get('value').isJSXExpressionContainer()
        ) {
          surface(
            a,
            a.get('value').get('expression'),
            label,
            null,
            custom ? 'Component event prop' : 'Control',
          );
        }
    },
    ArrayExpression(p) {
      const els = p.get('elements');
      if (
        els.length !== 3 ||
        !els[0].isStringLiteral() ||
        !methods.has(els[0].node.value)
      )
        return;
      if (!els[2].isFunction() && !els[2].isIdentifier()) return;
      const pattern =
        els[1].isRegExpLiteral() && !els[1].node.flags
          ? regexRoute(els[1].node.pattern)
          : cleanPath(stringValue(els[1]));
      route(p, els[0].node.value, pattern, els[2], 'Method/path/handler table');
    },
    StringLiteral(p) {
      if (!test || !p.node.value.startsWith('/')) return;
      const title = p.findParent((a) => Boolean(testName(a)));
      if (title)
        facts.tests.push({
          ...at(file, title),
          name: testName(title),
          pattern: cleanPath(p.node.value),
        });
    },
    CallExpression(p) {
      const callee = p.get('callee'),
        args = p.get('arguments'),
        owner = owned(p),
        loc = at(file, p);
      const called = symbolRef(callee, file);
      if (called && owner) facts.calls.push({ owner, target: called, ...loc });
      const member =
        callee.isMemberExpression() && !callee.node.computed
          ? prop(callee.node.property)
          : null;
      if (member === 'addEventListener') {
        const id = domId(callee.get('object')),
          event = stringValue(args[0]);
        if (id && ['click', 'change', 'submit', 'input'].includes(event))
          surface(p, args[1], null, id);
      }
      if (
        callee.isIdentifier({ name: 'h' }) &&
        ['button', 'form', 'input'].includes(stringValue(args[0]))
      ) {
        for (const attr of locators)
          surface(
            p,
            field(args[1], attr),
            stringValue(field(args[1], 'aria-label')) || stringValue(args[2]),
          );
      }
      if (member) {
        const server = boundServer(callee.get('object'));
        if (server?.type === 'app' && member === 'use' && args.length === 2) {
          const r = boundServer(args[1]),
            prefix = cleanPath(stringValue(args[0]));
          if (r?.type === 'router' && prefix)
            mounts.set(r.id, [...(mounts.get(r.id) ?? []), prefix]);
        }
        if (server && args.length === 2)
          route(
            p,
            member.toUpperCase(),
            cleanPath(stringValue(args[0])),
            args[1],
            'Framework route',
            server.type === 'router' ? server.id : null,
          );
        const store = storageObject(callee.get('object'));
        if (store && ['setItem', 'removeItem'].includes(member))
          facts.effects.push({
            ...loc,
            owner,
            kind: 'storage',
            store,
            op: member,
            slot: stringValue(args[0]) ?? '(dynamic key)',
          });
      }
      const write = fsWrite(callee);
      if (write)
        facts.effects.push({ ...loc, owner, kind: 'write', op: write });
      const globalFetch =
        (callee.isIdentifier({ name: 'fetch' }) &&
          !p.scope.getBinding('fetch')) ||
        (member === 'fetch' &&
          ['window', 'globalThis'].includes(callee.node.object.name) &&
          !p.scope.getBinding(callee.node.object.name));
      const helper =
        callee.isIdentifier() &&
        /^(?:get|post|put|patch|del)$/i.test(callee.node.name);
      if (!globalFetch && !helper) return;
      const method = globalFetch
        ? fetchMethod(args[1])
        : callee.node.name.toUpperCase().replace(/^DEL$/, 'DELETE');
      const raw = stringValue(args[0], true),
        pattern = cleanPath(raw);
      if (
        !pattern ||
        !methods.has(method) ||
        (helper && !pattern.startsWith('/api/'))
      ) {
        if (globalFetch) facts.skippedRequests++;
        return;
      }
      facts.effects.push({
        ...loc,
        owner,
        kind: 'http',
        method,
        pattern,
        via: globalFetch ? 'fetch' : 'helper name',
      });
    },
  });
  facts.routes = facts.routes.flatMap((r) =>
    r.router === null
      ? [r]
      : (mounts.get(r.router) ?? []).map((prefix) => ({
          ...r,
          pattern: cleanPath(prefix + r.pattern),
        })),
  );
  return facts;
}
