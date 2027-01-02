// The daemon's own preview pages and policies, read from its source.
import { readFileSync } from 'node:fs';

const ROUTES = new URL('../../core-rs/crates/mainframe-server/src/routes/', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROUTES), 'utf8');
const template = (path) => read(path).replace('/*__GUARD__*/', () => read('preview_guard.js'));
const json = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** The Rust string literal after `marker`. */
function policy(marker, path = 'html_previews.rs') {
  const source = read(path);
  const start = source.indexOf('"', source.indexOf(marker) + marker.length) + 1;
  const text = source.slice(start, source.indexOf('"', start)).replaceAll(/\\\n\s*/g, '');
  if (!text.includes("default-src 'none'")) throw new Error(`No policy after ${marker}`);
  return text;
}

/** An `html_render` preview in a chat. */
function chat(html) {
  const page = json(read('html_previews/head.html') + html);
  return {
    policy: policy('const POLICY: &str ='),
    html: template('html_previews/host.html').replace('"__PAGE__"', () => page),
  };
}

/** A workspace report without development tunnels. */
function report(html, styles = {}) {
  return {
    policy: policy('HOST_POLICY: &str =').replace('{sources}', "'none'"),
    html: template('workspace_html/host.html'),
    report: { html, scripts: {}, styles, images: {} },
  };
}

/** An artifact's page, with its bundled styles and what its person allowed. */
export function artifact(html, styles = {}, { network = false, downloads = false, saved = null } = {}) {
  const files = Object.fromEntries(
    Object.entries(styles).map(([path, css]) => [path, `data:text/css;base64,${btoa(css)}`]),
  );
  const page = {
    path: 'index.html',
    html,
    files,
    sandbox: downloads ? 'allow-scripts allow-downloads' : 'allow-scripts',
    network,
    saved,
  };
  return {
    policy: policy('format!(', 'bundle_previews/policy.rs')
      .replace('{sandbox}', page.sandbox)
      .replaceAll('{remote}', network ? ' https:' : '')
      .replace('{connect}', network ? 'https: wss:' : "'none'"),
    html: template('bundle_previews/host.html').replace('"__PREVIEW__"', () => json(page)),
  };
}

/** The previews without network. */
export const hosts = { chat, report, artifact };
