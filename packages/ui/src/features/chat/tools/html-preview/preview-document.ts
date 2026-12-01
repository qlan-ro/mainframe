/**
 * The document an `html_render` preview runs as (todo #437). The agent's HTML
 * never runs at the app's or the daemon's origin: it goes into a `srcdoc`
 * iframe sandboxed to an opaque origin, behind a Content Security Policy the
 * host writes ahead of it. The sandbox stops same-origin access, storage,
 * forms, popups, downloads and top navigation; the policy stops every
 * network request and nested load. Neither alone is enough (an iframe
 * sandbox does not block requests, and nothing here stops the frame's own
 * navigation), so the frame mounts only in a build `mount-gate.ts` allows,
 * and only after `isolation-probe.ts` has seen this policy enforced in the
 * running webview.
 */

/** Scripts, nothing else: no `allow-same-origin`, forms, popups, modals, downloads or top navigation. */
export const PREVIEW_SANDBOX = 'allow-scripts';

/** Every powerful feature off, for webviews that honour Permissions Policy. */
export const PREVIEW_ALLOW = [
  'camera',
  'microphone',
  'geolocation',
  'clipboard-read',
  'clipboard-write',
  'display-capture',
  'fullscreen',
  'payment',
  'usb',
  'serial',
  'hid',
  'bluetooth',
]
  .map((feature) => `${feature} 'none'`)
  .join('; ');

const directives = (scripts: string) => [
  "default-src 'none'",
  `script-src ${scripts}`,
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "manifest-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
];

/** The host's policy for a preview: inline code and data URLs only, no requests of any kind. */
export const PREVIEW_CSP = directives("'unsafe-inline'").join('; ');

/** The same policy, plus the one host script the probe runs. */
export function probeCsp(probeScriptUrl: string): string {
  return directives(`'unsafe-inline' ${probeScriptUrl}`).join('; ');
}

const attr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** Policy, charset and referrer rules come first: nothing in `body` can precede them. */
function head(csp: string): string {
  const content = attr(csp);
  return (
    '<!doctype html><html><head>' +
    '<meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${content}">` +
    '<meta name="referrer" content="no-referrer">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>html{background:#fff;color:#111;color-scheme:light}</style>' +
    '</head>'
  );
}

/**
 * The preview's `srcdoc`. The agent's markup follows the host's head, so its
 * own `<html>`, `<head>` or CSP meta can add rules but never remove them.
 */
export function previewDocument(html: string): string {
  return head(PREVIEW_CSP) + html;
}

/** The probe: the preview's policy, a flag an inline script sets, and the host's probe script. */
export function probeDocument({
  scriptUrl,
  nonce,
  target,
}: {
  scriptUrl: string;
  nonce: string;
  target: string;
}): string {
  return (
    head(probeCsp(scriptUrl)) +
    '<body><script>window.__mfInlineScripts=true</script>' +
    `<script src="${attr(scriptUrl)}" data-nonce="${attr(nonce)}" data-target="${attr(target)}"></script>` +
    '</body></html>'
  );
}
