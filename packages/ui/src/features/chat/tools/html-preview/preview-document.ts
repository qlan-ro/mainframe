/**
 * The document an `html_render` preview runs as (todo #437). The agent's HTML
 * never runs in the app's webview: it opens in the isolated renderer
 * (`src-tauri/src/html_preview`), a native webview with no IPC, which serves
 * it from a scheme of its own under a header policy the page cannot remove:
 * this policy plus `sandbox allow-scripts` (`DOCUMENT_CSP` in `policy.rs`).
 * The same policy also leads the document as a meta tag, so it still holds
 * if the document is ever loaded some other way.
 */
import { probeScript } from './probe-script';

/** The renderer's policy without its sandbox, which only a header can carry. Kept equal to `policy.rs`. */
export const PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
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
].join('; ');

const attr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** Policy, charset and referrer rules come first: nothing in `body` can precede them. */
function head(): string {
  return (
    '<!doctype html><html><head>' +
    '<meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${attr(PREVIEW_CSP)}">` +
    '<meta name="referrer" content="no-referrer">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>html{background:#fff;color:#111;color-scheme:light}</style>' +
    '</head>'
  );
}

/**
 * The preview's document. The agent's markup follows the host's head, so its
 * own `<html>`, `<head>` or CSP meta can add rules but never remove them.
 */
export function previewDocument(html: string): string {
  return head() + html;
}

/** The probe: the preview's policy, a flag an inline script sets, and the probe script, inline like any page's. */
export function probeDocument(target: string): string {
  // The target is embedded in an inline script as JSON, which does not escape `</script`: refuse one that could
  // close the element.
  if (/<\/script/i.test(target)) throw new Error('invalid probe target');
  return (
    head() +
    '<body><script>window.__mfInlineScripts=true</script>' +
    `<script>${probeScript(target)}</script>` +
    '</body></html>'
  );
}
