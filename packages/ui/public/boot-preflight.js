// Runs in <head> right after boot-theme.js (classic script, allowed by CSP 'self').
// Starts local daemon requests and WebSocket handshakes
// in parallel with loading the JS entry. One-shot consumed by boot-preflight.ts.
(function () {
  var port = window.__MAINFRAME_BOOT_PORT__;
  if (typeof port !== 'number' || port <= 0 || port > 65535) return;

  var base = 'http://127.0.0.1:' + port;
  var wsBase = 'ws://127.0.0.1:' + port;
  var fetches = {};
  var sockets = {};

  function trackFetch(method, url) {
    var key = method + ' ' + url;
    var init = method === 'POST' ? { method: 'POST' } : undefined;
    var entry = { promise: null, failed: false };
    entry.promise = fetch(url, init).then(
      function (res) {
        if (!res.ok) entry.failed = true;
        return res;
      },
      function (err) {
        entry.failed = true;
        throw err;
      },
    );
    entry.promise.catch(function () {});
    fetches[key] = entry;
    return entry;
  }

  function readLastSessionId() {
    try {
      var raw = localStorage.getItem('mf:last-session::local');
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      var id = parsed && parsed.state && parsed.state.lastSessionId;
      if (typeof id === 'string' && id.length > 0 && id.indexOf('__LOCALID_') !== 0) return id;
    } catch {}
    return null;
  }

  function openSideBandSocket() {
    var ws = new WebSocket(wsBase);
    var rec = { kind: 'sideband', ws: ws, opened: false, closed: false, errored: false, buffer: [], adopted: false };
    ws.onopen = function () {
      rec.opened = true;
    };
    ws.onmessage = function (ev) {
      if (!rec.adopted) rec.buffer.push(ev.data);
    };
    ws.onerror = function () {
      rec.errored = true;
    };
    ws.onclose = function () {
      rec.closed = true;
    };
    sockets[wsBase] = rec;
  }

  var acpStarted = false;
  function startAcpPreflight(profile) {
    if (acpStarted || bag.acpClaimed) return;
    acpStarted = true;
    var acpUrl = wsBase + '/acp/' + encodeURIComponent(profile);
    if (sockets[acpUrl]) return;
    var initReq = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: 2,
        info: { name: 'mainframe-ui', version: '0.0.0' },
        capabilities: {
          elicitation: { form: {} },
          _meta: {
            '_mainframe.dev': {
              revisionCursors: true,
              replayResultPreviews: true,
              compressedReplay: true,
              windowedHistory: true,
              lazyToolImages: true,
              heartbeat: true,
              queuedPrompts: true,
              retryMarkers: true,
              resync: true,
              transcriptCleared: true,
              turnRows: true,
              binaryHistoryFrames: true,
            },
          },
        },
      },
    });
    var ws = new WebSocket(acpUrl);
    ws.binaryType = 'arraybuffer';
    var rec = {
      kind: 'acp',
      ws: ws,
      opened: false,
      closed: false,
      errored: false,
      adopted: false,
      initSent: false,
      initReq: initReq,
      initReply: null,
      postInitBuffer: [],
    };
    ws.onopen = function () {
      rec.opened = true;
      if (!rec.adopted && !rec.initSent) {
        rec.initSent = true;
        ws.send(initReq);
      }
    };
    ws.onmessage = function (ev) {
      if (rec.adopted) return;
      var data = ev.data;
      if (rec.initReply === null && typeof data === 'string') {
        try {
          var msg = JSON.parse(data);
          if (msg && msg.id === 1) {
            rec.initReply = data;
            return;
          }
        } catch {}
      }
      rec.postInitBuffer.push(data);
    };
    ws.onerror = function () {
      rec.errored = true;
    };
    ws.onclose = function () {
      rec.closed = true;
    };
    sockets[acpUrl] = rec;
  }

  var lastId = readLastSessionId();
  var bag = {
    port: port,
    healthOk: false,
    fetches: fetches,
    sockets: sockets,
  };
  window.__MF_BOOT_PREFLIGHT__ = bag;

  var healthEntry = trackFetch('GET', base + '/health');
  healthEntry.promise.then(
    function (res) {
      if (res.ok) bag.healthOk = true;
    },
    function () {},
  );

  openSideBandSocket();
  trackFetch('GET', base + '/api/projects');

  if (!lastId) return;
  var encoded = encodeURIComponent(lastId);
  var chatEntry = trackFetch('GET', base + '/api/chats/' + encoded);
  trackFetch('POST', base + '/api/chats/' + encoded + '/resume?waitFor=transcript&initialWindow=true');

  chatEntry.promise
    .then(function (response) {
      return response.ok ? response.clone().json() : null;
    })
    .then(function (body) {
      var chat = body && body.data;
      if (chat && chat.status !== 'archived') startAcpPreflight(chat.adapterId || 'claude');
    })
    .catch(function () {});
})();
