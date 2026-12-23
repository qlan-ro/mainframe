// The daemon's own preview pages and policies, read from its source.
import { readFileSync } from 'node:fs';

const ROUTES = new URL('../../core-rs/crates/mainframe-server/src/routes/', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROUTES), 'utf8');
const template = (path) => read(path).replace('/*__GUARD__*/', () => read('preview_guard.js'));
const json = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** The Rust string literal after `marker`. */
function policy(marker) {
  const source = read('html_previews.rs');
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

export const hosts = { chat, report };
