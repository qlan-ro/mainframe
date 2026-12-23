// The scripts of a page without network. Its policy stops requests, but peer connections,
// documents nested in the page and link hints are outside every policy. So none may exist.
//
// The page can replace any built-in function later. So these capture what they call, and
// they run before the page's own scripts.

const CLOSED_TAGS = 'link,embed,frame,iframe,frameset,fencedframe,portal,object';

// A tag, or the attribute that opens a shadow root from markup, only comes from its literal
// name in the text. Renaming that name works in every parsing context, for a parser that is
// already half way through a page, and for its look-ahead.
function closedMarkup() {
  const { apply } = Reflect;
  const { exec } = RegExp.prototype;
  const { slice } = String.prototype;
  const names =
    /<(\/?)(?:[^\s/<>:]*:)?(?:(link|embed|frame)|iframe|frameset|fencedframe|portal|object)(?=[\s/>])|shadowrootmode/gi;
  return (value) => {
    const text = `${value}`;
    let closed = '';
    let from = 0;
    names.lastIndex = 0;
    for (let match; (match = apply(exec, names, [text])); from = names.lastIndex) {
      const tag = match[1] === undefined ? 'data-closed' : `<${match[1]}${match[2] ? 'meta' : 'x-closed'}`;
      closed += apply(slice, text, [from, match.index]) + tag;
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
}

function closeWrites(closed) {
  const { apply } = Reflect;
  const { exec } = RegExp.prototype;
  const { slice } = String.prototype;
  const partial = /<[^\s<>]*$/;
  // A name cut in two by separate writes waits for its other half.
  let held = '';
  const write = (end) => (native, self, args) => {
    let text = held;
    for (let i = 0; i < args.length; i++) text += `${args[i]}`;
    text += end;
    const match = apply(exec, partial, [text]);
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
  const { matches } = Element.prototype;
  const made = (native, self, args) => {
    const element = apply(native, self, args);
    return apply(matches, element, [CLOSED_TAGS]) ? apply(createElement, self, ['x-closed']) : element;
  };
  wrap(Document.prototype, 'createElement', made);
  wrap(Document.prototype, 'createElementNS', made);
  wrap(CustomElementRegistry.prototype, 'define', (native, self, args) => {
    const base = args[2]?.extends;
    if (base === undefined) return apply(native, self, [args[0], args[1]]);
    const name = `${base}`;
    if (apply(matches, apply(createElement, document, [name]), [CLOSED_TAGS])) throw new TypeError(`${name} is closed`);
    return apply(native, self, [args[0], args[1], { extends: name }]);
  });
}

/** Takes closed elements out of a document or shadow root, and out of the templates in it. */
function stripper() {
  const { apply } = Reflect;
  const { remove } = Element.prototype;
  const { nodeType } = Object.getOwnPropertyDescriptors(Node.prototype);
  const { content } = Object.getOwnPropertyDescriptors(HTMLTemplateElement.prototype);
  const page = [Document.prototype.querySelector, Document.prototype.querySelectorAll];
  const part = [DocumentFragment.prototype.querySelector, DocumentFragment.prototype.querySelectorAll];
  const Template = HTMLTemplateElement;
  return function strip(root, deep) {
    const find = apply(nodeType.get, root, []) === 9 ? page : part;
    for (let node; (node = apply(find[0], root, [CLOSED_TAGS]));) apply(remove, node, []);
    if (!deep) return;
    const templates = apply(find[1], root, ['template']);
    for (let i = 0; templates[i]; i++) {
      if (templates[i] instanceof Template) strip(apply(content.get, templates[i], []), true);
    }
  };
}

/** An XML entity or a new document's root can name a tag without its literal text. */
function closeDocuments(closed, strip) {
  const { apply } = Reflect;
  const made = (native, self, args) => {
    const document = apply(native, self, args);
    strip(document, true);
    return document;
  };
  wrap(DOMImplementation.prototype, 'createDocument', made);
  wrap(DOMParser.prototype, 'parseFromString', (native, self, args) => made(native, self, [closed(args[0]), args[1]]));
}

/** The functions above keep closed elements from existing. This removes one that still appears. */
function watchTree(strip) {
  const { apply } = Reflect;
  const Observer = MutationObserver;
  const { observe } = Observer.prototype;
  const watch = (root) => apply(observe, new Observer(() => strip(root)), [root, { childList: true, subtree: true }]);
  watch(document);
  wrap(Element.prototype, 'attachShadow', (native, self, args) => {
    const root = apply(native, self, args);
    watch(root);
    return root;
  });
}

function closeNetwork() {
  for (const name of Object.getOwnPropertyNames(window)) {
    if (/^(webkit)?RTC|^XSLTProcessor$/.test(name)) delete window[name];
  }
  const closed = closedMarkup();
  const strip = stripper();
  closeMarkup(closed);
  closeWrites(closed);
  closeElements();
  closeDocuments(closed, strip);
  watchTree(strip);
}

/** The page a preview without network runs. `html` is the whole document. */
function closedPage(html) {
  const parts = [closedMarkup, wrap, closeMarkup, closeWrites, closeElements, stripper, closeDocuments, watchTree];
  const guard = `(() => { const CLOSED_TAGS = '${CLOSED_TAGS}'; ${parts.join('\n')} (${closeNetwork})(); })();`;
  const head = '<!doctype html><meta http-equiv="x-dns-prefetch-control" content="off">';
  return `${head}<script>${guard} document.currentScript.remove();<\/script>${closedMarkup()(html)}`;
}

/** Turns a bundled stylesheet's link into the style it loads, because the page keeps no links. */
function inlineStylesheet(link, url) {
  const style = link.ownerDocument.createElement('style');
  if (link.media) style.media = link.media;
  style.textContent = `@import url("${url}");`;
  link.replaceWith(style);
}
