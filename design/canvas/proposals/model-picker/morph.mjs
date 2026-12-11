/** Redraws `host` from HTML, keeping nodes so focus, scroll, pointer capture and transitions survive. */
export function morph(host, html) {
  const next = document.createElement('template');
  next.innerHTML = html;
  children(host, next.content);
}

const keyOf = (node) => (node.nodeType === 1 ? `${node.nodeName}:${node.getAttribute('data-k') ?? ''}` : '#text');

function children(live, next) {
  const pool = [...live.childNodes];
  let cursor = live.firstChild;
  for (const want of [...next.childNodes]) {
    const at = pool.findIndex((node) => keyOf(node) === keyOf(want));
    const node = at < 0 ? want : pool.splice(at, 1)[0];
    if (at >= 0) sync(node, want);
    if (node !== cursor) live.insertBefore(node, cursor);
    else cursor = cursor.nextSibling;
  }
  for (const node of pool) node.remove();
}

function sync(live, next) {
  if (live.nodeType !== 1) {
    if (live.data !== next.data) live.data = next.data;
    return;
  }
  for (const { name } of [...live.attributes]) if (!next.hasAttribute(name)) live.removeAttribute(name);
  for (const { name, value } of [...next.attributes])
    if (live.getAttribute(name) !== value) live.setAttribute(name, value);
  children(live, next);
}
