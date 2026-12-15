// Runs in <head> right after boot-theme.js (classic script, allowed by CSP 'self').
// Starts local daemon boot requests, validated boot-tail, and WebSocket handshakes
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
    } catch (e) {}
    return null;
  }

  function readUiPrefs() {
    var out = { historyTurns: 10, sidebarView: 'chats' };
    try {
      var raw = localStorage.getItem('mf:ui-prefs');
      if (!raw) return out;
      var parsed = JSON.parse(raw);
      var state = parsed && parsed.state;
      if (!state) return out;
      if (typeof state.historyTurns === 'number' && isFinite(state.historyTurns)) {
        out.historyTurns = Math.round(Math.min(50, Math.max(2, state.historyTurns)));
      }
      if (typeof state.sidebarView === 'string' && state.sidebarView !== 'settings') {
        out.sidebarView = state.sidebarView;
      }
    } catch (e) {}
    return out;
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
  function startAcpPreflight(profile, chatId, cwd, historyTurns) {
    if (acpStarted) return;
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
    var resumeReq = cwd
      ? JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'session/resume',
          params: {
            sessionId: chatId,
            cwd: cwd,
            replayFrom: { type: 'start' },
            _meta: { '_mainframe.dev': { window: { turns: historyTurns } } },
          },
        })
      : null;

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
      resumeSent: false,
      resumeReq: resumeReq,
      postInitBuffer: [],
      onUpdate: null,
    };
    ws.onopen = function () {
      rec.opened = true;
      if (!rec.adopted && !rec.initSent) {
        rec.initSent = true;
        ws.send(initReq);
      }
      if (rec.onUpdate) rec.onUpdate('open');
    };
    ws.onmessage = function (ev) {
      if (rec.adopted) return;
      var data = ev.data;
      if (rec.initReply === null && typeof data === 'string') {
        try {
          var msg = JSON.parse(data);
          if (msg && msg.id === 1) {
            rec.initReply = data;
            if (rec.resumeReq && !rec.resumeSent) {
              rec.resumeSent = true;
              ws.send(rec.resumeReq);
            }
            if (rec.onUpdate) rec.onUpdate('initReply');
            return;
          }
        } catch (e) {}
      }
      rec.postInitBuffer.push(data);
      if (rec.onUpdate) rec.onUpdate('frame');
    };
    ws.onerror = function () {
      rec.errored = true;
      if (rec.onUpdate) rec.onUpdate('error');
    };
    ws.onclose = function () {
      rec.closed = true;
      if (rec.onUpdate) rec.onUpdate('close');
    };
    sockets[acpUrl] = rec;
  }

  function resolveCwd(chat, projects) {
    if (!chat) return null;
    if (chat.worktreePath) return chat.worktreePath;
    if (chat.noProject) return chat.scratchPath || null;
    if (!Array.isArray(projects)) return null;
    for (var i = 0; i < projects.length; i++) {
      if (projects[i] && projects[i].id === chat.projectId && projects[i].path) {
        return projects[i].path;
      }
    }
    return null;
  }

  var lastId = readLastSessionId();
  var prefs = readUiPrefs();
  var bag = {
    port: port,
    healthOk: false,
    fetches: fetches,
    sockets: sockets,
    bootTail: null,
  };
  window.__MF_BOOT_PREFLIGHT__ = bag;

  var networkStarted = false;
  function startNetworkPreflight(tailData) {
    if (networkStarted) return;
    networkStarted = true;

    var healthEntry = trackFetch('GET', base + '/health');
    healthEntry.promise.then(
      function (res) {
        if (res.ok) bag.healthOk = true;
      },
      function () {},
    );

    openSideBandSocket();
    trackFetch('GET', base + '/api/chats?includeTemporary=true');
    var projectsEntry = trackFetch('GET', base + '/api/projects');

    if (!lastId) return;
    var encoded = encodeURIComponent(lastId);
    var chatEntry = trackFetch('GET', base + '/api/chats/' + encoded);
    trackFetch('POST', base + '/api/chats/' + encoded + '/resume?waitFor=transcript&initialWindow=true');

    if (tailData && tailData.adapterId) {
      startAcpPreflight(tailData.adapterId, lastId, tailData.cwd || null, prefs.historyTurns);
      return;
    }

    // Fallback ACP preflight when boot-tail returns 204 or non-chat view is active.
    Promise.all([
      chatEntry.promise.then(function (r) {
        return r.ok ? r.clone().json() : null;
      }),
      projectsEntry.promise.then(function (r) {
        return r.ok ? r.clone().json() : null;
      }),
    ]).then(
      function (pair) {
        var chat = pair[0] && pair[0].data ? pair[0].data : null;
        var projects = pair[1] && pair[1].data ? pair[1].data : null;
        if (!chat || chat.status === 'archived') return;
        startAcpPreflight(chat.adapterId || 'claude', lastId, resolveCwd(chat, projects), prefs.historyTurns);
      },
      function () {},
    );
  }

  var hasTauriInvoke =
    window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function';

  if (lastId && prefs.sidebarView === 'chats' && hasTauriInvoke) {
    // Run in-process Tauri IPC before any fetch/WebSocket so WebKit.Networking XPC
    // spin-up does not stall the early transcript paint.
    bag.bootTail = window.__TAURI_INTERNALS__
      .invoke('get_boot_tail', { chatId: lastId, turns: prefs.historyTurns })
      .then(function (data) {
        if (data && Array.isArray(data.messages) && data.messages.length > 0) {
          bag.healthOk = true;
          setTimeout(function () {
            startNetworkPreflight(data);
          }, 0);
          return data;
        }
        startNetworkPreflight(null);
        return null;
      })
      .catch(function () {
        startNetworkPreflight(null);
        return null;
      });
    return;
  }

  startNetworkPreflight(null);
  if (lastId && prefs.sidebarView === 'chats') {
    var encodedId = encodeURIComponent(lastId);
    bag.bootTail = fetch(base + '/api/chats/' + encodedId + '/boot-tail?turns=' + prefs.historyTurns)
      .then(function (res) {
        if (res.status !== 200) return null;
        return res.json();
      })
      .then(function (body) {
        var data = body && body.data ? body.data : null;
        if (!data || !Array.isArray(data.messages) || data.messages.length === 0) return null;
        startAcpPreflight(data.adapterId || 'claude', lastId, data.cwd || null, prefs.historyTurns);
        return data;
      })
      .catch(function () {
        return null;
      });
  }
})();
