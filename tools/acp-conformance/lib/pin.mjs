import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatJson } from './json-format.mjs';

export const HARNESS_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const VENDOR_DIR = join(HARNESS_ROOT, 'vendor', 'v2');
export const PIN_FILE = join(HARNESS_ROOT, 'pin', 'upstream.json');
export const INVENTORY_FILE = join(HARNESS_ROOT, 'pin', 'inventory.json');
/** Vendored name to upstream path. LICENSE ships with the schema because upstream is Apache-2.0. */
export const UPSTREAM_PATHS = {
  'schema.json': 'schema/v2/schema.json',
  'meta.json': 'schema/v2/meta.json',
  'meta.unstable.json': 'schema/v2/meta.unstable.json',
  LICENSE: 'LICENSE',
};
export const PINNED_FILES = Object.keys(UPSTREAM_PATHS);

const FULL_SHA = /^[0-9a-f]{40}$/;

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** The digests git and the pin record for one file's exact bytes. */
export function digests(bytes) {
  const header = Buffer.from(`blob ${bytes.length}\0`);
  return {
    gitBlobSha1: createHash('sha1').update(header).update(bytes).digest('hex'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  };
}

export function loadPin() {
  const pin = readJson(PIN_FILE);
  if (!FULL_SHA.test(pin.revision)) throw new Error(`pin revision must be a full commit SHA, got "${pin.revision}"`);
  return pin;
}

/** Problems with the vendored copies; empty when every byte matches the pin. */
export function verifyVendored(pin = loadPin(), dir = VENDOR_DIR) {
  const problems = [];
  for (const name of PINNED_FILES) {
    const expected = pin.files[name];
    if (!expected) {
      problems.push(`${name}: not recorded in pin/upstream.json`);
      continue;
    }
    const actual = digests(readFileSync(join(dir, name)));
    for (const key of ['gitBlobSha1', 'sha256', 'bytes']) {
      if (actual[key] !== expected[key]) problems.push(`${name}: ${key} ${actual[key]} != pinned ${expected[key]}`);
    }
  }
  return problems;
}

/** The pinned schema and manifests, refusing to load bytes that drifted from the pin. */
export function loadPinnedSpec() {
  const problems = verifyVendored();
  if (problems.length) throw new Error(`vendored ACP files do not match the pin:\n  ${problems.join('\n  ')}`);
  return loadSpecFrom(VENDOR_DIR);
}

export function loadSpecFrom(dir) {
  return {
    schema: readJson(join(dir, 'schema.json')),
    meta: readJson(join(dir, 'meta.json')),
    metaUnstable: readJson(join(dir, 'meta.unstable.json')),
  };
}

function rawUrl(repository, revision, upstreamPath) {
  return `https://raw.githubusercontent.com/${repository}/${revision}/${upstreamPath}`;
}

/** Fetches every pinned file at `revision` as raw bytes. */
export async function fetchUpstream(revision, pin = loadPin()) {
  if (!FULL_SHA.test(revision)) throw new Error(`--rev must be a full 40-character commit SHA, got "${revision}"`);
  const files = {};
  for (const name of PINNED_FILES) {
    const url = rawUrl(pin.repository, revision, UPSTREAM_PATHS[name]);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`GET ${url} answered ${response.status}`);
    files[name] = Buffer.from(await response.arrayBuffer());
  }
  return files;
}

export function specFromBuffers(files) {
  return {
    schema: JSON.parse(files['schema.json'].toString('utf8')),
    meta: JSON.parse(files['meta.json'].toString('utf8')),
    metaUnstable: JSON.parse(files['meta.unstable.json'].toString('utf8')),
  };
}

/** Rewrites the vendored files and the pin for a new revision. */
export function writePin(revision, release, files, pin = loadPin()) {
  const next = { ...pin, revision, release, files: {} };
  for (const name of PINNED_FILES) {
    writeFileSync(join(VENDOR_DIR, name), files[name]);
    next.files[name] = { upstreamPath: UPSTREAM_PATHS[name], ...digests(files[name]) };
  }
  writeFileSync(PIN_FILE, formatJson(next));
  return next;
}
