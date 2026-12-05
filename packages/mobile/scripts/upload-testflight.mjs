#!/usr/bin/env node
// Uploads a signed .ipa to App Store Connect and readies it for internal TestFlight.
//
//   node scripts/upload-testflight.mjs <build.ipa> [--notes "What to Test text"] [--no-wait]
//   node scripts/upload-testflight.mjs --check   # verify the key and API access only
//   add --skip-upload to finish the post-upload steps for a build already uploaded
//
// The App Store Connect API key lives in the qlan-ro Expo account's EAS credentials, so
// no .p8 is kept on disk: the logged-in `eas` session (run `eas whoami` first) fetches it
// into a private temp dir that is removed afterwards. This reaches into eas-cli's build
// internals (paths below); if an eas-cli upgrade moves them, the script fails loudly.
//
// Steps: altool upload → wait for processing to reach VALID → set the en-US "What to Test"
// notes → add the build to internal beta groups that don't already get every build.
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXPO_ACCOUNT = 'qlan-ro';
const ASC_KEY_ID = process.env.MAINFRAME_ASC_KEY_ID;
const ASC_APP_ID = process.env.MAINFRAME_ASC_APP_ID;
const API = 'https://api.appstoreconnect.apple.com/v1';

if (!ASC_KEY_ID || !ASC_APP_ID) {
  throw new Error('Set MAINFRAME_ASC_KEY_ID and MAINFRAME_ASC_APP_ID before uploading');
}

const args = process.argv.slice(2);
const ipa = args.find((a) => !a.startsWith('--') && a.endsWith('.ipa'));
const notesAt = args.indexOf('--notes');
const notes = notesAt >= 0 ? args[notesAt + 1] : undefined;
const wait = !args.includes('--no-wait');
const checkOnly = args.includes('--check');
// Re-runs the post-upload steps for a build App Store Connect already has.
const skipUpload = args.includes('--skip-upload');
if (!checkOnly && (!ipa || !fs.existsSync(ipa))) {
  console.error('usage: node scripts/upload-testflight.mjs <build.ipa> [--notes "…"] [--no-wait] [--skip-upload] | --check');
  process.exit(64);
}

function plist(key) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mainframe-ipa-'));
  try {
    execFileSync('unzip', ['-q', '-o', ipa, 'Payload/*.app/Info.plist', '-d', tmp]);
    const app = fs.readdirSync(path.join(tmp, 'Payload'))[0];
    return execFileSync('/usr/libexec/PlistBuddy', ['-c', `Print ${key}`, path.join(tmp, 'Payload', app, 'Info.plist')])
      .toString()
      .trim();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function fetchAscKey() {
  const easBuild = path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'eas-cli/build/');
  const require = createRequire(import.meta.url);
  const Session = require(easBuild + 'user/SessionManager').default;
  const { createGraphqlClient } = require(easBuild + 'commandUtils/context/contextUtils/createGraphqlClient');
  const list = require(easBuild + 'credentials/ios/api/graphql/queries/AppStoreConnectApiKeyQuery').AppStoreConnectApiKeyQuery;
  const detail = require(easBuild + 'graphql/queries/AppStoreConnectApiKeyQuery').AppStoreConnectApiKeyQuery;
  const session = new Session();
  const client = createGraphqlClient({ accessToken: session.getAccessToken(), sessionSecret: session.getSessionSecret() });
  const match = (await list.getAllForAccountAsync(client, EXPO_ACCOUNT)).find((k) => k.keyIdentifier === ASC_KEY_ID);
  if (!match) throw new Error(`ASC key ${ASC_KEY_ID} is not in the ${EXPO_ACCOUNT} EAS credentials (is \`eas whoami\` logged in?)`);
  return detail.getByIdAsync(client, match.id);
}

function jwt(key) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'ES256', kid: key.keyIdentifier, typ: 'JWT' })}.${b64({
    iss: key.issuerIdentifier,
    iat: now,
    exp: now + 15 * 60,
    aud: 'appstoreconnect-v1',
  })}`;
  const sig = crypto.sign('sha256', Buffer.from(unsigned), { key: key.keyP8, dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${sig.toString('base64url')}`;
}

async function asc(key, method, route, body) {
  const res = await fetch(API + route, {
    method,
    headers: { Authorization: `Bearer ${jwt(key)}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${route} → ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

class SkipUpload extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const key = await fetchAscKey();
if (checkOnly) {
  const app = await asc(key, 'GET', `/apps/${ASC_APP_ID}`);
  console.log(`ASC key ${key.keyIdentifier} works: ${app.data.attributes.name} (${app.data.attributes.bundleId})`);
  process.exit(0);
}
const version = plist('CFBundleShortVersionString');
const buildNumber = plist('CFBundleVersion');
console.log(`${skipUpload ? 'Finishing' : 'Uploading'} ${path.basename(ipa)}: ${version} (${buildNumber})`);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mainframe-upload-auth-'));
fs.chmodSync(dir, 0o700);
const keyPath = path.join(dir, `AuthKey_${key.keyIdentifier}.p8`);
try {
  fs.writeFileSync(keyPath, key.keyP8, { mode: 0o600 });
  if (skipUpload) throw new SkipUpload();
  const upload = spawnSync(
    'xcrun',
    ['altool', '--upload-app', '--type', 'ios', '-f', ipa, '--api-key', key.keyIdentifier, '--api-issuer', key.issuerIdentifier, '--p8-file-path', keyPath],
    { stdio: 'inherit' },
  );
  if (upload.status !== 0) throw new Error(`altool upload failed (exit ${upload.status})`);
} catch (err) {
  if (!(err instanceof SkipUpload)) throw err;
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
if (!wait) process.exit(0);

// Processing usually takes 5–15 minutes; give it up to 45.
let build;
for (let i = 0; i < 90; i++) {
  const found = await asc(
    key,
    'GET',
    `/builds?filter[app]=${ASC_APP_ID}&filter[version]=${buildNumber}&filter[preReleaseVersion.version]=${version}&limit=1`,
  );
  build = found.data[0];
  const state = build?.attributes.processingState ?? 'NOT_FOUND';
  console.log(`processing: ${state}`);
  if (state === 'VALID') break;
  if (state === 'FAILED' || state === 'INVALID') throw new Error(`build processing ended ${state}`);
  await sleep(30_000);
}
if (build?.attributes.processingState !== 'VALID') throw new Error('build did not finish processing within 45 minutes');

if (notes) {
  const existing = await asc(key, 'GET', `/builds/${build.id}/betaBuildLocalizations`);
  const enUS = existing.data.find((l) => l.attributes.locale === 'en-US');
  if (enUS) {
    await asc(key, 'PATCH', `/betaBuildLocalizations/${enUS.id}`, {
      data: { type: 'betaBuildLocalizations', id: enUS.id, attributes: { whatsNew: notes } },
    });
  } else {
    await asc(key, 'POST', '/betaBuildLocalizations', {
      data: {
        type: 'betaBuildLocalizations',
        attributes: { locale: 'en-US', whatsNew: notes },
        relationships: { build: { data: { type: 'builds', id: build.id } } },
      },
    });
  }
  console.log('What to Test notes set');
}

const groups = await asc(key, 'GET', `/betaGroups?filter[app]=${ASC_APP_ID}&filter[isInternalGroup]=true`);
for (const group of groups.data) {
  if (group.attributes.hasAccessToAllBuilds) {
    console.log(`internal group "${group.attributes.name}" receives every build`);
    continue;
  }
  await asc(key, 'POST', `/betaGroups/${group.id}/relationships/builds`, { data: [{ type: 'builds', id: build.id }] });
  console.log(`added to internal group "${group.attributes.name}"`);
}
const detail = await asc(key, 'GET', `/builds/${build.id}/buildBetaDetail`);
console.log(`${version} (${buildNumber}) internal TestFlight state: ${detail.data.attributes.internalBuildState}`);
