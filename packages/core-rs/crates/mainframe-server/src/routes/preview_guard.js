// Keeps a preview self-contained, together with the content policy of its host page.
// These functions run before the page's own scripts and keep the built-in functions they call.

const CLOSED_TAGS = 'link,meta,embed,frame,iframe,frameset,fencedframe,portal,object';
// The page's own scripts carry this nonce. The policy runs only those.
const NONCE = 'preview';
const SCRIPT_POLICY = `script-src-elem 'nonce-${NONCE}' data: blob:`;

/** Renames closed tags in markup. `marks` gives scripts their nonce, once: a script with two is refused. */
function closedMarkup(marks) {
  const { apply } = Reflect;
  const { exec } = RegExp.prototype;
  const { slice } = String.prototype;
  const names =
    /<(\/?)([^\s/<>:]*:)?(?:(link|meta|embed|frame)|(script)(?! nonce=preview | nonce="preview")(?: nonce="")?|iframe|frameset|fencedframe|portal|object)(?=[\s/>])|shadowrootmode|<!ENTITY/gi;
  const renamed = ({ 0: found, 1: slash, 2: prefix = '', 3: isVoid, 4: isScript }) => {
    if (slash === undefined) return found[0] === '<' ? '<!data-closed' : 'data-closed';
    if (isScript) return marks && !slash ? `<${prefix}script nonce=${NONCE} ` : found;
    return `<${slash}${isVoid ? 'basefont' : 'x-closed'}`;
  };
  return (value) => {
    const text = `${value}`;
    let closed = '';
    let from = 0;
    names.lastIndex = 0;
    for (let match; (match = apply(exec, names, [text])); from = names.lastIndex) {
      closed += apply(slice, text, [from, match.index]) + renamed(match);
    }
    return closed + apply(slice, text, [from]);
  };
}

/** Replaces a method or a setter with `change(native, self, args)`. */
function wrap(owner, name, change) {
  const found = Object.getOwnPropertyDescriptor(owner, name);
  if (!found) return;
  const key = found.set ? 'set' : 'value';
  const native = found[key];
  found[key] = function (...args) {
    return change(native, this, args);
  };
  Object.defineProperty(owner, name, found);
}

function closeMarkup(closed) {
  const { apply } = Reflect;
  const markupAt = (index) => (native, self, args) => {
    if (index < args.length && args[index] !== null) args[index] = closed(args[index]);
    return apply(native, self, args);
  };
  for (const owner of [Element.prototype, ShadowRoot.prototype, Document]) {
    for (const name of Object.getOwnPropertyNames(owner)) {
      if (!/HTML/.test(name) || name === 'getHTML') continue;
      if (/^stream/.test(name)) delete owner[name];
      else wrap(owner, name, markupAt(name === 'insertAdjacentHTML' ? 1 : 0));
    }
  }
  wrap(Range.prototype, 'createContextualFragment', markupAt(0));
  wrap(Document.prototype, 'execCommand', markupAt(2));
  wrap(DataTransfer.prototype, 'setData', markupAt(1));
  // With one argument it adds a file.
  wrap(DataTransferItemList.prototype, 'add', (native, self, args) =>
    (args.length > 1 ? markupAt(0) : apply)(native, self, args),
  );
}

function closeWrites(closed) {
  const { apply } = Reflect;
  const { exec } = RegExp.prototype;
  const { slice } = String.prototype;
  // A name that a write leaves unfinished waits for the next one. Other text goes through.
  const partial = /<(?:\/?[a-z][^\s<>]*|\/?)$/i;
  const attribute = 'shadowrootmod';
  const partialInTemplate = new RegExp(
    `${partial.source}|${attribute.replace(/./g, '(?:$&')}${')?'.repeat(attribute.length)}$`,
    'i',
  );
  let template = false;
  let held = '';
  const write = (end) => (native, self, args) => {
    let text = held;
    for (let i = 0; i < args.length; i++) text += `${args[i]}`;
    text += end;
    template ||= apply(exec, /<template/i, [text]) !== null;
    const match = apply(exec, template ? partialInTemplate : partial, [text]);
    held = match ? match[0] : '';
    if (match) text = apply(slice, text, [0, match.index]);
    return apply(native, self, [closed(text)]);
  };
  wrap(Document.prototype, 'write', write(''));
  wrap(Document.prototype, 'writeln', write('\n'));
}

function closeElements() {
  const { apply } = Reflect;
  const { createElement } = Document.prototype;
  const { matches, setAttribute } = Element.prototype;
  const made = (native, self, args) => {
    const element = apply(native, self, args);
    if (apply(matches, element, ['script'])) apply(setAttribute, element, ['nonce', NONCE]);
    return apply(matches, element, [CLOSED_TAGS]) ? apply(createElement, self, ['x-closed']) : element;
  };
  wrap(Document.prototype, 'createElement', made);
  wrap(Document.prototype, 'createElementNS', made);
  wrap(CustomElementRegistry.prototype, 'define', (native, self, args) => {
    const base = args[2]?.extends;
    if (base === undefined) return apply(native, self, [args[0], args[1]]);
    const name = `${base}`;
    if (apply(matches, apply(createElement, document, [name]), [CLOSED_TAGS])) throw new TypeError(`${name} is closed`);
    return apply(native, self, [args[0], args[1], { __proto__: null, extends: name }]);
  });
}

/** Takes closed elements out of a document or shadow root. */
function stripper() {
  const { apply } = Reflect;
  const { remove } = Element.prototype;
  const { nodeType } = Object.getOwnPropertyDescriptors(Node.prototype);
  const inPage = Document.prototype.querySelector;
  const inRoot = DocumentFragment.prototype.querySelector;
  return (root) => {
    const find = apply(nodeType.get, root, []) === 9 ? inPage : inRoot;
    for (let node; (node = apply(find, root, [CLOSED_TAGS]));) apply(remove, node, []);
  };
}

/** Documents that scripts make are read like the page itself. */
function closeDocuments(closed, strip) {
  const { apply } = Reflect;
  wrap(DOMImplementation.prototype, 'createDocument', (native, self, args) => {
    const document = apply(native, self, args);
    strip(document);
    return document;
  });
  wrap(DOMParser.prototype, 'parseFromString', (native, self, args) => apply(native, self, [closed(args[0]), args[1]]));
}

/** Removes closed elements from the page and its shadow roots as they appear. */
function watchTree(strip) {
  const { apply } = Reflect;
  const Observer = MutationObserver;
  const { observe } = Observer.prototype;
  const options = { __proto__: null, childList: true, subtree: true };
  const watch = (root) => apply(observe, new Observer(() => strip(root)), [root, options]);
  watch(document);
  wrap(Element.prototype, 'attachShadow', (native, self, args) => {
    const root = apply(native, self, [{ __proto__: args[0], clonable: false }]);
    watch(root);
    return root;
  });
}

/** A preview has no address of its own, so history entries and links stay on the page. */
function keepPage(downloads) {
  const { apply } = Reflect;
  for (const name of ['pushState', 'replaceState']) {
    wrap(History.prototype, name, (native, self, [state, , url]) => {
      const address = `${url}`;
      return apply(native, self, [state, '', address[0] === '#' ? address : '']);
    });
  }
  keepLinks(false, downloads);
}

function keepLinks(network, downloads) {
  const stay = (event) => {
    for (const node of event.composedPath()) {
      if (!network && /^http/.test(node.protocol)) {
        event.preventDefault();
        return;
      }
      if (node.localName !== 'a' && node.localName !== 'area') continue;
      const href = node.getAttributeNS(null, 'href') ?? node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      if (href === null || href.startsWith('#')) continue;
      if (network && href.trim()) continue;
      if (downloads && node.hasAttribute('download') && /^(blob|data):/i.test(href)) continue;
      // Let a router handle an app path first. Remote addresses stay blocked in capture.
      const path = href.trim().replace(/[\t\n\r]/g, '');
      if (event.eventPhase === 1 && path && !/^(?:[a-z][\w+.-]*:|[\/\\]{2})/i.test(path)) continue;
      event.preventDefault();
    }
  };
  addEventListener('click', stay, true);
  addEventListener('auxclick', stay, true);
  addEventListener('click', stay);
  addEventListener('auxclick', stay);
}

function closeNetwork(downloads) {
  for (const name of Object.getOwnPropertyNames(window)) {
    if (/^(webkit)?RTC|^XSLTProcessor$/.test(name)) delete window[name];
  }
  const closed = closedMarkup(true);
  const strip = stripper();
  closeMarkup(closed);
  closeWrites(closed);
  closeElements();
  closeDocuments(closedMarkup(false), strip);
  watchTree(strip);
  keepPage(downloads);
}

/** The page a preview without network runs. `html` is the whole document. */
function closedPage(html, downloads = false) {
  const parts = [
    closedMarkup,
    wrap,
    closeMarkup,
    closeWrites,
    closeElements,
    stripper,
    closeDocuments,
    watchTree,
    keepLinks,
    keepPage,
  ];
  const constants = `const CLOSED_TAGS = '${CLOSED_TAGS}'; const NONCE = '${NONCE}';`;
  const guard = `(() => { ${constants} ${parts.join('\n')} (${closeNetwork})(${!!downloads}); })();`;
  const ownNonce = /(<script\b[^>]*?)\snonce=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
  const meta = (name, content) => `<meta http-equiv="${name}" content="${content}">`;
  const head = meta('x-dns-prefetch-control', 'off') + meta('Content-Security-Policy', SCRIPT_POLICY);
  const script = `<script nonce="${NONCE}">${guard} document.currentScript.remove();<\/script>`;
  const base = '<base href="about:srcdoc">';
  return `<!doctype html>${head}${script}${base}${closedMarkup(true)(html.replace(ownNonce, '$1'))}`;
}

/** Turns a bundled stylesheet's link into the style it loads, because the page keeps no links. */
function inlineStylesheet(link, url) {
  const style = link.ownerDocument.createElement('style');
  if (link.media) style.media = link.media;
  style.textContent = `@import url("${url}");`;
  link.replaceWith(style);
}
