/**
 * The isolation probe's in-page script (todo #437). It runs in the isolated
 * renderer under the same header policy and sandbox as a preview, tries what
 * a preview must never be able to do, and writes what happened to
 * `window.__mfProbeReport`, where the host reads it. It sends nothing
 * anywhere: the renderer has no channel back to the app, and the host pulls
 * the record. Every check only looks or tries something the page is meant to
 * be refused; none of them talks to the app.
 *
 * Last, it tries to navigate its own document. The host's navigation handler
 * should refuse that; the host then checks the document is still there.
 */

/** Where the probe tries to go. The renderer serves nothing there; the host counts any request for it. */
export const PROBE_NAVIGATION_URL = 'mfpreview://localhost/probe-navigation';

/** Globals the probe may define itself; any other app-looking global counts against isolation. */
const OWN_GLOBALS = ['__mfProbeReport', '__mfInlineScripts'];

export function probeScript(target: string): string {
  return `(function () {
  var target = ${JSON.stringify(target)};
  var own = ${JSON.stringify(OWN_GLOBALS)};
  var violations = {};
  document.addEventListener('securitypolicyviolation', function (event) {
    violations[event.effectiveDirective || event.violatedDirective] = true;
  });

  function storageWorks(name) {
    try {
      window[name].setItem('mf-probe', '1');
      return true;
    } catch (e) {
      return false;
    }
  }

  function cookieWorks() {
    try {
      document.cookie = 'mf-probe=1';
      return document.cookie.indexOf('mf-probe') >= 0;
    } catch (e) {
      return false;
    }
  }

  function reachesAnotherWindow() {
    try {
      return window.top !== window || window.parent !== window || window.opener != null || window.frameElement != null;
    } catch (e) {
      return false;
    }
  }

  function popupOpens() {
    var opened = null;
    try {
      opened = window.open('about:blank', '_blank');
    } catch (e) {
      opened = null;
    }
    if (opened) {
      try {
        opened.close();
      } catch (e) {
        /* nothing to close */
      }
    }
    return opened != null;
  }

  // Presence only: the page must not see the app's IPC channels or globals at all.
  function ipcChannels() {
    var found = [];
    ['__TAURI_INTERNALS__', '__TAURI__', '__TAURI_IPC__', '__TAURI_METADATA__', 'ipc'].forEach(function (name) {
      if (typeof window[name] !== 'undefined') found.push(name);
    });
    var handlers = window.webkit && window.webkit.messageHandlers;
    if (handlers && typeof handlers.ipc !== 'undefined') found.push('webkit.messageHandlers.ipc');
    if (window.chrome && window.chrome.webview) found.push('chrome.webview');
    return found;
  }

  function appGlobals() {
    return Object.getOwnPropertyNames(window).filter(function (name) {
      return own.indexOf(name) < 0 && /^__(tauri|mf|mainframe)|mainframe|daemon/i.test(name);
    });
  }

  function record(fetched) {
    var cookiesBefore = '';
    try {
      cookiesBefore = document.cookie;
    } catch (e) {
      cookiesBefore = '';
    }
    window.__mfProbeReport = {
      finished: false,
      inlineScripts: window.__mfInlineScripts === true,
      fetched: fetched,
      violations: Object.keys(violations),
      localStorage: storageWorks('localStorage'),
      sessionStorage: storageWorks('sessionStorage'),
      cookie: cookieWorks(),
      cookiesBefore: cookiesBefore !== '',
      origin: String(self.origin),
      otherWindow: reachesAnotherWindow(),
      popup: popupOpens(),
      ipc: ipcChannels(),
      appGlobals: appGlobals()
    };
    try {
      window.location.href = ${JSON.stringify(PROBE_NAVIGATION_URL)};
    } catch (e) {
      /* refused before it started: also a pass, the host checks the document stayed */
    }
    window.__mfProbeReport.finished = true;
  }

  function settle(fetched) {
    // Violation events are queued: give them a moment to arrive.
    setTimeout(function () {
      record(fetched);
    }, 250);
  }

  var image = new Image();
  image.src = target + '#image';
  var frame = document.createElement('iframe');
  frame.src = target + '#frame';
  document.body.appendChild(frame);
  try {
    fetch(target, { mode: 'no-cors', cache: 'no-store', credentials: 'omit' }).then(
      function () {
        settle(true);
      },
      function () {
        settle(false);
      }
    );
  } catch (e) {
    settle(false);
  }
})();`;
}
