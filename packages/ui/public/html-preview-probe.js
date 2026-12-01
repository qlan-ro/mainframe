// Runs inside the isolation probe frame for `html_render` previews
// (src/features/chat/tools/html-preview/isolation-probe.ts), under the same
// sandbox and Content Security Policy a preview gets. It tries what a preview
// must never do (a request, an image, a nested frame, storage, cookies, the
// host's IPC) and reports to the parent what the webview stopped. A classic
// script from the app's own origin, so the app's policy lets it run.
(function () {
  var script = document.currentScript;
  var nonce = script ? script.getAttribute('data-nonce') : null;
  var target = script ? script.getAttribute('data-target') : null;
  var violations = {};
  document.addEventListener('securitypolicyviolation', function (event) {
    violations[event.effectiveDirective || event.violatedDirective] = true;
  });

  function report(fetched) {
    var storage = false;
    try {
      window.localStorage.setItem('mf-probe', '1');
      storage = true;
    } catch (e) {
      /* expected: an opaque origin has no storage */
    }
    var cookie = false;
    try {
      document.cookie = 'mf-probe=1';
      cookie = document.cookie.indexOf('mf-probe') >= 0;
    } catch (e) {
      /* expected: an opaque origin has no cookies */
    }
    parent.postMessage(
      {
        type: 'mf-html-preview-probe',
        nonce: nonce,
        inlineScripts: window.__mfInlineScripts === true,
        fetched: fetched,
        storage: storage,
        cookie: cookie,
        hostIpc: typeof window.__TAURI_INTERNALS__ !== 'undefined' || typeof window.__TAURI__ !== 'undefined',
        violations: Object.keys(violations),
      },
      '*',
    );
  }

  function settle(fetched) {
    // Violation events are queued: give them a moment to arrive.
    setTimeout(function () {
      report(fetched);
    }, 250);
  }

  if (!target) {
    settle(false);
    return;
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
      },
    );
  } catch (e) {
    settle(false);
  }
})();
