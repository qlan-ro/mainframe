// The daemon's own preview pages and policies, read from its source.
import { readFileSync } from 'node:fs';

const ROUTES = new URL('../../core-rs/crates/mainframe-server/src/routes/', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROUTES), 'utf8');
const json = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** The first Rust string literal after `marker`. */
function literal(path, marker) {
  const source = read(path);
  const start = source.indexOf('"', source.indexOf(marker) + marker.length) + 1;
  const text = source.slice(start, source.indexOf('"', start)).replaceAll(/\\\n\s*/g, '');
  if (!text.includes("default-src 'none'")) throw new Error(`No policy after ${marker} in ${path}`);
  return text;
}

const template = (path) => read(path).replace('/*__GUARD__*/', () => read('preview_guard.js'));

function artifact(html, { network = false, saved = null, files = {} } = {}) {
  const page = { path: 'index.html', html, files, sandbox: 'allow-scripts', network, saved };
  return {
    policy: literal('bundle_previews/policy.rs', 'format!(')
      .replace('{sandbox}', 'allow-scripts')
      .replaceAll('{remote}', network ? ' https:' : '')
      .replace('{connect}', network ? 'https: wss:' : "'none'"),
    html: template('bundle_previews/host.html').replace('"__PREVIEW__"', () => json(page)),
  };
}

function report(html, { styles = {} } = {}) {
  return {
    policy: literal('html_previews.rs', 'HOST_POLICY: &str =').replace('{sources}', "'none'"),
    html: template('workspace_html/host.html'),
    report: { html, scripts: {}, styles, images: {} },
  };
}

function chat(html) {
  return {
    policy: literal('html_previews.rs', 'const POLICY: &str ='),
    html: template('html_previews/host.html').replace('"__PAGE__"', () => json(read('html_previews/head.html') + html)),
  };
}

export const hosts = { artifact, report, chat };
