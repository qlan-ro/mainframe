const script = (code) => `<script>${code}<\/script>`;
const text = (html) => JSON.stringify(html).replaceAll('</', '<\\/');
const run = (code) => script(`try { ${code} } catch {} top.postMessage('ran', '*');`);

const peer = ({ stun }) => `
  const peer = new RTCPeerConnection({ iceServers: [{ urls: '${stun}' }] });
  peer.createDataChannel('x');
  peer.createOffer().then((offer) => peer.setLocalDescription(offer));`;

/** Pages that use the network. `to` names the listeners, and each page says when its script ran. */
export const online = {
  'a peer connection': (to) => run(peer(to)),
  'a request': (to) => run(`fetch('${to.url}').catch(() => {}); new Image().src = '${to.url}';`),
  'a link hint': (to) => `<link rel="preconnect" href="${to.url}">` + run(''),
  'a nested document': (to) =>
    run(`const frame = document.createElement('iframe'); frame.srcdoc = ${text(script(peer(to)))};
      document.documentElement.append(frame);`),
  'a new address': (to) => run(`addEventListener('load', () => setTimeout(() => { location.href = '${to.url}'; }));`),
  'a script address': (to) =>
    run(`const address = 'javascript:' + encodeURIComponent(${text(text(script(peer(to))))});
      addEventListener('load', () => setTimeout(() => { location.href = address; }));`),
  'a link to a new window': (to) =>
    `<a href="${to.url}" target="_blank">x</a>` + run(`document.querySelector('a').click();`),
};

/** The pages of `online` that need a peer connection to be heard. */
export const peers = ['a peer connection', 'a nested document', 'a script address'];

/** Moves within the page, by links, scripts and history entries, and reports where each step led. */
export const moving = `<style>#end { margin-top: 3000px }</style>
  <a id="tab" href="#" onclick="opened = true">Tab</a> <a id="toc" href="#end">End</a>
  <a id="stopped" href="#end" onclick="event.stopPropagation()">End</a>
  <svg><a id="drawn" xlink:href="#end"><text>End</text></a></svg><map name="m"><area id="area" href="#end"></map>
  <a id="outside" href="https://preview.invalid/">Elsewhere</a><div id="host"></div><p id="end">end</p>
  <script>
    let opened = false;
    const root = document.getElementById('host').attachShadow({ mode: 'closed' });
    root.innerHTML = '<a href="#end">End</a>';
    const wait = () => new Promise((resolve) => setTimeout(resolve, 60));
    const click = (id) => () => document.getElementById(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const steps = {
      link: click('toc'), stopped: click('stopped'), drawn: click('drawn'), area: click('area'),
      shadow: () => root.querySelector('a').click(),
      href: () => { location.href = '#end'; }, replace: () => location.replace('#end'),
      top: click('tab'), outside: click('outside'),
      push: () => history.pushState({ step: 1 }, '', '#end'),
      query: () => history.pushState({ step: 2 }, '', '?step=2'),
    };
    addEventListener('load', async () => {
      const places = {};
      for (const [name, step] of Object.entries(steps)) {
        location.hash = '';
        scrollTo(0, 0);
        await wait();
        step();
        await wait();
        places[name] = location.hash + (scrollY > 1000 ? ' in view' : '');
        if (history.state) places[name] += ' step ' + history.state.step;
      }
      top.postMessage({ opened, places }, '*');
    });
  <\/script>`;

/** A page that writes itself again once, and says each time its script runs. */
export const rewriting = `<body><script>
    top.postMessage('ran', '*');
    addEventListener('load', () => {
      if (window.rewritten) return;
      window.rewritten = true;
      const page = document.documentElement.outerHTML;
      document.open();
      document.write(page);
      document.close();
    });
  <\/script>`;

/** A page that uses only what it carries, and reports what worked. */
export const ordinary = `<html lang="en"><head><link rel="stylesheet" href="a.css">
  <script nonce="own">window.log = [];<\/script></head>
  <body><p id="styled" style="height: 777px">x</p><button onclick="log.push('handler')">b</button>
  <script>
    document.write('<table>'); for (const n of [1, 2]) document.write('<tr><td>' + n + '</td></tr>');
    document.write('</table><script>log.push("written")<\\/script>');
  <\/script>
  <p id="less"><script>document.write('1 <2');<\/script></p>
  <svg><script>log.push('svg')<\/script></svg><my-tag></my-tag>
  <canvas width="2" height="2" style="border: 3px solid"></canvas><template><i>copy</i></template>
  <form>
    <input name="name" value="Ana"><label><input type="checkbox" id="check">Check</label>
    <button type="button" id="send" onclick="log.push('sent ' + new FormData(this.form).get('name'))">Send</button>
  </form>
  <script>
    customElements.define('my-tag', class extends HTMLElement {
      connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = '<b>shadow</b>'; }
    });
    const list = document.createElement('ul'); list.innerHTML = '<li>a<li>b'; document.body.append(list);
    const made = document.createElement('script'); made.textContent = "log.push('created')"; document.body.append(made);
    document.querySelector('button').click();
    const canvas = document.querySelector('canvas');
    const pen = canvas.getContext('2d');
    pen.fillStyle = 'rgb(9, 8, 7)';
    pen.fillRect(0, 0, 2, 2);
    document.querySelector('label').click();
    document.getElementById('send').click();
    document.body.append(document.querySelector('template').content.cloneNode(true));
    addEventListener('load', () => top.postMessage({
      log, lang: document.documentElement.lang, items: list.children.length,
      color: getComputedStyle(document.getElementById('styled')).color,
      cells: document.querySelectorAll('table td').length,
      less: document.getElementById('less').lastChild.data,
      pixel: [...pen.getImageData(0, 0, 1, 1).data], border: getComputedStyle(canvas).borderTopWidth,
      checked: document.getElementById('check').checked, copy: document.querySelector('body > i').textContent,
      shadow: document.querySelector('my-tag').shadowRoot.textContent,
    }, '*'));
  <\/script></body></html>`;
