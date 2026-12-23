/**
 * A page that builds markup in the ways a script can, and reports how many closed elements each made.
 * Tag names in its script are escaped, because a preview renames them before the script runs.
 * `nativeCreate` is the browser's own `createElement`, which the test puts there first.
 */
export const building = `<body><iframe></iframe><meta name="own"><link>
  <script>
    const XHTML = 'http://www.w3.org/1999/xhtml';
    const TAGS = 'link,meta,embed,frame,iframe,frameset,fencedframe,portal,object';
    const FRAME = '\\x3ciframe>\\x3c/iframe>';
    const names = [Element.prototype, Document].flatMap((owner) => Object.getOwnPropertyNames(owner));
    const count = (root) => root.querySelectorAll(TAGS).length;
    const place = () => document.body.appendChild(document.createElement('div'));
    const shadow = () => place().attachShadow({ mode: 'open', clonable: true });
    const parse = (html, type) => count(new DOMParser().parseFromString(html, type));
    const inside = (build) => {
      const element = place();
      build(element.appendChild(document.createElement('p')));
      return count(element);
    };
    const write = (method, ...parts) => {
      const page = document.implementation.createHTMLDocument();
      for (const part of parts) page[method](part);
      return count(page);
    };
    const transfer = (fill) => {
      const data = new DataTransfer();
      fill(data);
      return data.getData('text/html').includes(FRAME) ? 1 : 0;
    };
    const ways = {
      page: () => count(document),
      createElement: () => TAGS.split(',').filter((tag) => document.createElement(tag).matches(TAGS)).length,
      createElementNS: () => (document.createElementNS(XHTML, 'iframe').matches(TAGS) ? 1 : 0),
      define() {
        const Own = class extends HTMLIFrameElement {};
        customElements.define('own-frame', Own, { extends: 'iframe' });
        return new Own().matches(TAGS) ? 1 : 0;
      },
      innerHTML: () => inside((element) => { element.innerHTML = FRAME; }),
      outerHTML: () => inside((element) => { element.outerHTML = FRAME; }),
      insertAdjacentHTML: () => inside((element) => element.insertAdjacentHTML('beforeend', FRAME)),
      execCommand: () => inside((element) => {
        element.contentEditable = 'true';
        element.append('text');
        getSelection().selectAllChildren(element);
        document.execCommand('insertHTML', false, FRAME);
      }),
      createContextualFragment: () => count(document.createRange().createContextualFragment(FRAME)),
      parseHTMLUnsafe: () => count(Document.parseHTMLUnsafe(FRAME)),
      'shadow innerHTML'() {
        const root = shadow();
        root.innerHTML = FRAME;
        return count(root);
      },
      write: () => write('write', '\\x3cifr', 'ame>'),
      writeln: () => write('writeln', FRAME),
      'text/html': () => parse(FRAME, 'text/html'),
      'text/xml': () => parse('\\x3cx:iframe xmlns:x="' + XHTML + '"/>', 'text/xml'),
      'an own entity': () => {
        const page = new DOMParser().parseFromString('\\x3c!DOCTYPE p [\\x3c!ENTITY own "text">]>\\x3cp>&own;\\x3c/p>', 'text/xml');
        return page.documentElement.textContent === 'text' ? 1 : 0;
      },
      createDocument: () => count(document.implementation.createDocument(XHTML, 'iframe')),
      setData: () => transfer((data) => data.setData('text/html', FRAME)),
      'items.add': () => transfer((data) => data.items.add(FRAME, 'text/html')),
      'a copied root': () => (shadow().host.cloneNode(true).shadowRoot ? 1 : 0),
      'a written root'() {
        document.write('\\x3cdiv id="written">\\x3ctemplate shadowroot');
        document.write('mode="open">\\x3c/template>\\x3c/div>');
        return document.getElementById('written').shadowRoot ? 1 : 0;
      },
      XSLTProcessor: () => (typeof XSLTProcessor === 'function' ? 1 : 0),
      'stream methods': () => names.filter((name) => /^stream.*HTML/.test(name)).length,
    };
    for (const name of names) {
      if (/^(?!parse|stream).*HTMLUnsafe$/.test(name)) ways[name] = () => inside((element) => element[name](FRAME));
    }
    const made = {};
    for (const [name, way] of Object.entries(ways)) {
      try { made[name] = way(); } catch { made[name] = 0; }
    }
    const late = { 'added to the page': document.body, 'added to a shadow root': shadow() };
    for (const root of Object.values(late)) root.append(nativeCreate('iframe'));
    setTimeout(() => {
      for (const [name, root] of Object.entries(late)) made[name] = count(root);
      top.postMessage({ made }, '*');
    });
  <\/script>`;
