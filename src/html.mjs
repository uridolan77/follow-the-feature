import path from 'node:path';
import { parse } from 'parse5';
function words(node) {
  if (node.nodeName === '#text') return node.value;
  return (node.childNodes ?? [])
    .map(words)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
export function htmlControls(file, text) {
  const controls = [],
    scripts = [];
  function visit(n) {
    const attrs = Object.fromEntries(
      (n.attrs ?? []).map((a) => [a.name, a.value]),
    );
    if (
      n.tagName === 'script' &&
      attrs.src &&
      !/^(?:[a-z]+:|\/\/)/i.test(attrs.src)
    ) {
      const s = attrs.src.split(/[?#]/)[0];
      scripts.push(
        s.startsWith('/')
          ? s.slice(1)
          : path.posix.join(path.posix.dirname(file), s),
      );
    }
    if (
      attrs.id &&
      ['button', 'input', 'select', 'a', 'form'].includes(n.tagName)
    ) {
      const label =
        attrs['aria-label'] || words(n) || attrs.value || attrs.title;
      if (label)
        controls.push({
          id: attrs.id,
          text: label.slice(0, 90),
          file,
          line: n.sourceCodeLocation.startLine,
        });
    }
    for (const part of n.childNodes ?? []) visit(part);
  }
  visit(parse(text, { sourceCodeLocationInfo: true }));
  return { controls, scripts };
}
