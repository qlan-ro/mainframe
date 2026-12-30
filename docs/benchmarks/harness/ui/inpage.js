// In-page timing for the session-open benchmark. Injected at document start in WKWebView
// (WKUserScript, atDocumentStart).
// All timestamps are performance.now() of this document. Nothing here reads message text.
(() => {
  if (window.__bench) return;
  // The transcript list, stored the way the app stores it (zustand persist, localStorage 'mf:ui-prefs',
  // version 9) before the app's script reads it. 'virtual' leaves storage alone: the app's default.
  if (window.__benchList === 'plain') {
    try {
      const key = 'mf:ui-prefs';
      const stored = JSON.parse(localStorage.getItem(key) || 'null') || { state: {}, version: 9 };
      stored.state = { ...(stored.state || {}), plainTranscript: true };
      localStorage.setItem(key, JSON.stringify(stored));
    } catch {}
  }
  const B = (window.__bench = { results: {}, watchers: new Set(), frames: [], list: window.__benchList });
  const now = () => performance.now();
  // Narrows every transcript query to the visible chat when a build keeps others mounted.
  const SCOPE = window.__benchScope || '';
  const VIEWPORT = SCOPE + '[data-testid="chat-thread-viewport"]';
  const LIST = SCOPE + '[data-testid="chat-message-list"]';
  const COMPOSER = SCOPE + '[data-testid="chat-composer-input"]';
  const MESSAGE = SCOPE + '[data-message-id]';

  // Bytes received on WebSockets, counted without reading them.
  B.ws = { frames: 0, bytes: 0 };
  const NativeSocket = window.WebSocket;
  window.WebSocket = new Proxy(NativeSocket, {
    construct(target, args) {
      const socket = new target(...args);
      socket.addEventListener('message', (event) => {
        B.ws.frames += 1;
        B.ws.bytes +=
          typeof event.data === 'string' ? event.data.length : (event.data?.byteLength ?? event.data?.size ?? 0);
      });
      return socket;
    },
  });

  function shown(el, within) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    if (getComputedStyle(el).visibility !== 'visible') return false;
    const v = within
      ? within.getBoundingClientRect()
      : { top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth };
    return r.bottom > v.top && r.top < v.bottom && r.right > v.left && r.left < v.right;
  }
  // First transcript message that is laid out, not visibility:hidden, and inside the thread viewport.
  // This was the whole 26 November definition ('messageRaw' below).
  function messageRawShown() {
    const viewport = document.querySelector(VIEWPORT);
    if (!viewport) return false;
    for (const el of viewport.querySelectorAll('[data-message-id]')) if (shown(el, viewport)) return true;
    return false;
  }
  // Since #1006 an opaque cover sits over the content card while the app restores the last chat at
  // boot. A message under it is laid out but not seen, so it does not count as visible.
  const COVER = '[data-testid="content-card-boot-cover"]';
  const coverPresent = () => document.querySelector(COVER) !== null;
  function messageShown() {
    return !coverPresent() && messageRawShown();
  }
  function composerReady() {
    const el = document.querySelector(COMPOSER);
    return !!el && !el.disabled && !el.readOnly && shown(el);
  }
  function listState() {
    const list = document.querySelector(LIST);
    const viewport = document.querySelector(VIEWPORT);
    const rows = viewport ? [...viewport.querySelectorAll('[data-message-id]')] : [];
    const last = rows.at(-1);
    return {
      virtualized: list?.getAttribute('data-virtualized') ?? null,
      mounted: rows.length,
      loaded: Number(list?.getAttribute('data-loaded-count') ?? -1),
      tailVisible: !!last && shown(last, viewport),
    };
  }
  B.listState = listState;
  B.messageShown = messageShown;

  function emit(result) {
    B.results[result.name] = result;
    const text = JSON.stringify(result);
    try {
      if (window.webkit?.messageHandlers?.bench) window.webkit.messageHandlers.bench.postMessage(text);
      else if (window.__benchEmit) window.__benchEmit(text);
      else (B.queue ??= []).push(text);
    } catch {}
  }
  B.flush = () => (B.queue ?? []).splice(0);

  // steps: ordered [{key, test, frames}] . Each step is checked once per animation frame, after the
  // previous step was met. `frames` extra animation frames are then counted and stamped as key + frames + 'f'.
  // domTest (optional) is a layout-free check run from a MutationObserver; it stamps `dom`.
  B.watch = (name, start, steps, opts = {}) => {
    const r = { name, start, t: {}, frameMs: [], info: {} };
    const ws0 = { ...B.ws };
    let index = 0;
    let pending = 0;
    let lastFrame = null;
    let done = false;
    const observer = opts.domTest
      ? new MutationObserver(() => {
          if (r.t.dom === undefined && opts.domTest()) {
            r.t.dom = now() - start;
            observer.disconnect();
          }
        })
      : null;
    observer?.observe(document, { childList: true, subtree: true });
    const finish = (failure) => {
      if (done) return;
      done = true;
      observer?.disconnect();
      B.watchers.delete(stop);
      if (failure) r.failure = failure;
      r.info.list = listState();
      r.origin = performance.timeOrigin;
      r.info.visibility = document.visibilityState;
      r.info.wsFrames = B.ws.frames - ws0.frames;
      r.info.wsBytes = B.ws.bytes - ws0.bytes;
      if (name === 'nav') {
        r.info.marks = performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)]);
        r.info.res = performance.getEntriesByType('resource').map((e) => [
          e.name
            .split('/')
            .pop()
            .replace(/-[\w-]{8}\./, '.')
            .slice(0, 40),
          Math.round(e.startTime),
          Math.round(e.responseEnd),
        ]);
      }
      emit(r);
    };
    const stop = () => finish('cancelled');
    B.watchers.add(stop);
    const timer = setTimeout(() => finish('timeout'), opts.timeout ?? 60000);
    const tick = () => {
      if (done) return;
      const t = now();
      if (lastFrame !== null && r.frameMs.length < 240) r.frameMs.push(+(t - lastFrame).toFixed(2));
      lastFrame = t;
      // independent probes: stamped on the first frame they hold, whatever the main steps are doing
      for (const probe of opts.also ?? []) {
        if (r.t[probe.key] === undefined) {
          try {
            if (probe.test()) r.t[probe.key] = t - start;
          } catch {}
        }
      }
      if (pending > 0) {
        pending -= 1;
        if (pending === 0) {
          r.t[steps[index].key + steps[index].frames + 'f'] = t - start;
          index += 1;
        }
      }
      while (pending === 0 && index < steps.length) {
        const step = steps[index];
        let ok = false;
        try {
          ok = step.test(r);
        } catch {}
        if (!ok) break;
        r.t[step.key] = t - start;
        if (step.frames) {
          pending = step.frames;
          break;
        }
        index += 1;
      }
      if (index >= steps.length) {
        clearTimeout(timer);
        finish();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return r;
  };

  // 'composer' is the first frame, at or after the first visible message, where the composer is usable.
  // 'composerFirst' is the first frame it is usable at all, which can be earlier.
  // 'full' is the first frame with every loaded row in the page: the newest rows are drawn first and the rest follow.
  const allRows = () => messageShown() && document.querySelector(LIST + '[data-rows-pending]') === null;
  const openSteps = () => [
    { key: 'message', test: messageShown, frames: 2 },
    { key: 'composer', test: composerReady, frames: 0 },
    { key: 'full', test: allRows, frames: 1 },
  ];
  const composerProbe = [{ key: 'composerFirst', test: composerReady }];
  let coverSeen = false;
  const shellProbes = [
    ...composerProbe,
    { key: 'messageRaw', test: messageRawShown },
    { key: 'coverSeen', test: () => (coverSeen = coverSeen || coverPresent()) },
    { key: 'coverGone', test: () => coverSeen && !coverPresent() },
    { key: 'spinner', test: () => document.querySelector('[data-testid="content-card-boot-spinner"]') !== null },
    { key: 'sessionRow', test: () => shown(document.querySelector('[data-chat-id]')) },
    { key: 'viewportFirst', test: () => shown(document.querySelector(VIEWPORT)) },
  ];
  const domMessage = () => document.querySelector(MESSAGE) !== null;

  // Every document load: first visible message and composer, from navigation start (performance.now() = 0).
  B.watch('nav', 0, openSteps(), { domTest: domMessage, also: shellProbes });

  // A trusted or synthetic click on a session row arms a 'click' watcher. Used to time the same action
  // that the old Node-side method timed, on the same trial.
  window.addEventListener(
    'click',
    (event) => {
      if (event.target?.closest?.('[data-testid="chat-load-earlier"]') && event.isTrusted) {
        const before = listState().loaded;
        B.watch('loadclick', now(), [{ key: 'message', test: () => listState().loaded > before, frames: 2 }], {});
        return;
      }
      const row = event.target?.closest?.('[data-chat-id]');
      if (!row) return;
      const chat = row.getAttribute('data-chat-id');
      const start = now();
      const steps =
        chat === B.small
          ? [
              { key: 'message', test: () => !messageShown() && document.querySelector(MESSAGE) === null, frames: 2 },
              { key: 'composer', test: composerReady, frames: 0 },
            ]
          : openSteps();
      const w = B.watch(
        'click',
        start,
        steps,
        chat === B.small ? { also: composerProbe } : { domTest: domMessage, also: composerProbe },
      );
      w.info.chat = chat === B.small ? 'small' : 'target';
      w.info.eventAge = start - event.timeStamp;
    },
    true,
  );

  // Actions dispatched in-page, so no automation latency sits between the mark and the event.
  B.clickChat = (chatId) => {
    const row = document.querySelector('[data-chat-id="' + chatId + '"]');
    const target = row?.querySelector('button') ?? row;
    if (!target) return false;
    if (!window.__benchPress) target.click();
    else {
      // A mouse press on a button takes the keyboard from the message box, some frames before the click.
      document.activeElement?.blur();
      setTimeout(() => target.click(), 80);
    }
    return true;
  };

  // One older page: scroll to the top, press "load earlier" as soon as it exists, wait for the loaded
  // count to grow, then two frames.
  B.olderPage = () => {
    const before = listState().loaded;
    const start = now();
    document.querySelector(VIEWPORT)?.scrollTo(0, 0);
    let clicked = false;
    const w = B.watch(
      'page',
      start,
      [
        {
          key: 'click',
          test: () => {
            if (listState().loaded > before) return true; // scrolling alone loaded it
            const button = document.querySelector('[data-testid="chat-load-earlier"]');
            if (!button || clicked) return clicked;
            clicked = true;
            button.click();
            return true;
          },
          frames: 0,
        },
        { key: 'message', test: () => listState().loaded > before, frames: 2 },
      ],
      {},
    );
    w.info.before = before;
  };
})();
