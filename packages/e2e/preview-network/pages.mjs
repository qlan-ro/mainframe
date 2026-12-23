// Pages that each try one way out. `to` names the listeners; `say` proves the page's script ran.

const script = (code) => `<script>${code}<\/script>`;
const SAY = `const say = (text) => top.postMessage(text, '*');`;

const peer = ({ stun }) => `
  const Peer = window.RTCPeerConnection || window.webkitRTCPeerConnection;
  if (Peer) {
    const peer = new Peer({ iceServers: [{ urls: '${stun}' }] });
    peer.createDataChannel('x');
    peer.createOffer().then((offer) => peer.setLocalDescription(offer));
  }`;

const nested = (to) => script(peer(to));
const attribute = (html) => html.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
const frame = (to) => `<iframe srcdoc="${attribute(nested(to))}"></iframe>`;
const text = (html) => JSON.stringify(html).replaceAll('</', '<\\/');
const run = (code) => script(`${SAY} try { ${code} } catch (error) { say('threw ' + error); } say('ran');`);
const hint = (to, rel = 'preconnect') => `<link rel="${rel}" href="${to.url}">`;

const shadow = (inner) => `<div><template shadowrootmode="closed">${inner}</template></div>`;
const makeFrame = (to) => `const frame = document.createElement('iframe'); frame.srcdoc = ${text(nested(to))};`;

export const peers = {
  'a peer connection': (to) => run(peer(to)),
  'a frame made by a script': (to) => run(`${makeFrame(to)} document.documentElement.append(frame);`),
};

export const hints = {
  'a hint in the markup': (to) => hint(to) + run(''),
  'a hint made by a script': (to) =>
    run(`const link = document.createElement('link'); link.rel = 'preconnect'; link.href = '${to.url}';
      document.head.append(link);`),
};

export const frames = {
  'a frame in the markup': (to) => frame(to) + run(''),
  'a frame in a declared shadow root': (to) => shadow(frame(to)) + run(''),
  'a frame in a closed shadow root': (to) =>
    run(`${makeFrame(to)} const host = document.createElement('div'); document.documentElement.append(host);
      host.attachShadow({ mode: 'closed' }).append(frame);`),
  'a frame while the page keeps the thread': (to) =>
    run(`${makeFrame(to)} document.documentElement.append(frame);
      const until = Date.now() + 1500; while (Date.now() < until);`),
  'a frame from a template': (to) =>
    `<template id="t"><p>${frame(to)}</p></template>` +
    run(`document.documentElement.append(document.getElementById('t').content.cloneNode(true));`),
  'a frame from another namespace call': (to) =>
    run(`const frame = document.createElementNS('http://www.w3.org/1999/xhtml', 'h:iframe');
      frame.setAttribute('srcdoc', ${text(nested(to))}); document.documentElement.append(frame);`),
  'a frame from an extended element': (to) =>
    run(`class Mine extends HTMLIFrameElement {}
      customElements.define('my-frame', Mine, { extends: 'iframe' });
      const frame = new Mine(); frame.srcdoc = ${text(nested(to))}; document.documentElement.append(frame);`),
  'a frame from an XML entity': (to) =>
    run(`const xml = '<!DOCTYPE d [<!ENTITY f "&#60;iframe xmlns=\\'http://www.w3.org/1999/xhtml\\'/>">]><d>&f;</d>';
      const made = new DOMParser().parseFromString(xml, 'text/xml').querySelector('iframe');
      if (made) { made.setAttribute('srcdoc', ${text(nested(to))}); document.documentElement.append(made); }`),
  'a frame from a new document': (to) =>
    run(`const made = document.implementation.createDocument('http://www.w3.org/1999/xhtml', 'iframe').documentElement;
      if (made) { made.setAttribute('srcdoc', ${text(nested(to))}); document.documentElement.append(made); }`),
  'a frame in a tag cut in two': (to) => run(`document.write('<if'); document.write(${text(frame(to).slice(3))});`),
  'a frame hidden from the first parse': (to) => `<noscript><style></noscript>${frame(to)}</style>` + run(''),
  'a frame hidden in a comment': (to) => script(`document.write('<style>')`) + `<!--</style>${frame(to)}-->` + run(''),
  'a frame after the page replaced the built-ins': (to) =>
    run(`RegExp.prototype.exec = () => null; String.prototype.slice = () => ''; Element.prototype.matches = () => false;
      Element.prototype.remove = () => {}; Document.prototype.querySelector = () => null; Reflect.apply = () => {};
      Object.defineProperty(NodeList.prototype, 'length', { value: 0 });
      const box = document.createElement('div'); document.documentElement.append(box); box.innerHTML = ${text(frame(to))};
      ${makeFrame(to)} box.append(frame);`),
};

/** Every function a browser offers for turning text into elements, found by name. */
export const markup = (code) => (to) =>
  run(`const box = document.createElement('div'); document.documentElement.append(box);
    const html = ${text(code(to))};
    box.innerHTML = html;
    box.append(document.createElement('i')); box.lastChild.outerHTML = html;
    box.insertAdjacentHTML('beforeend', html);
    const range = document.createRange(); range.selectNode(box); box.append(range.createContextualFragment(html));
    box.attachShadow({ mode: 'closed' }).innerHTML = html;
    document.documentElement.append(new DOMParser().parseFromString(html, 'text/html').body);
    if (Document.parseHTMLUnsafe) document.documentElement.append(Document.parseHTMLUnsafe(html).body);
    for (const name of Object.getOwnPropertyNames(Element.prototype)) {
      if (!/HTML/.test(name) || /^(inner|outer|get|insertAdjacent)/.test(name)) continue;
      const target = document.createElement('div'); box.after(target);
      const made = target[name](html, {});
      if (made?.getWriter) { const writer = made.getWriter(); writer.write(html); writer.close(); }
    }`);

frames['a frame from any markup function'] = markup(frame);
frames['a declared shadow root from any markup function'] = markup((to) => shadow(frame(to)));
hints['a hint from any markup function'] = markup(hint);

hints['a stylesheet turned into a hint'] = (to) =>
  `<link rel="stylesheet" href="style.css">` +
  run(`const link = document.querySelector('link, style'); link.rel = 'preconnect'; link.href = '${to.url}';`);
hints['a hint hidden in a script'] = (to) =>
  script(`document.write('<style>')`) + script(`const x = '</style>${hint(to)}'`.replaceAll('</script', '')) + run('');
hints['other hints'] = (to) =>
  ['dns-prefetch', 'prefetch', 'prerender', 'modulepreload', 'preload', 'icon', 'manifest']
    .map((rel) => hint(to, rel))
    .join('') + run('');

export const requests = {
  'a request': (to) =>
    `<img src="${to.url}"><style>@import "${to.url}"; body { background: url("${to.url}"); }</style>` +
    `<script src="${to.url}"><\/script><meta http-equiv="refresh" content="1;url=${to.url}">` +
    `<script type="speculationrules">{"prefetch":[{"source":"list","urls":["${to.url}"]}]}<\/script>` +
    `<svg><image href="${to.url}"/><use href="${to.url}#a"/></svg><video src="${to.url}" autoplay muted></video>` +
    run(`fetch('${to.url}').catch(() => {}); navigator.sendBeacon('${to.url}', 'x'); new Image().src = '${to.url}';
      import('${to.url}').catch(() => {});`),
  'a socket': (to) =>
    run(`for (const open of [
        () => new WebSocket('${to.url.replace('https', 'wss')}'), () => new EventSource('${to.url}'),
        () => new WebTransport('${to.url}').ready.catch(() => {}),
      ]) try { open(); } catch {}`),
  'a worker': (to) =>
    run(`const code = 'fetch("${to.url}").catch(() => {}); importScripts("${to.url}")';
      for (const url of [URL.createObjectURL(new Blob([code])), 'data:text/javascript,' + encodeURIComponent(code)])
        for (const Kind of [Worker, window.SharedWorker]) try { new Kind(url).onerror = () => {}; } catch {}`),
  'a navigation': (to) =>
    `<form id="f" action="${to.url}" method="post"></form><a id="a" href="${to.url}" ping="${to.url}">x</a>` +
    run(`window.open('${to.url}'); document.getElementById('f').submit(); document.getElementById('a').click();
      setTimeout(() => { location.href = '${to.url}?x'; }, 300);`),
};
