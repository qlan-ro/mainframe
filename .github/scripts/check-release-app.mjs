// Refuses a Mac release whose Computer Use can't work: the helper is missing, a development build
// or signed by somebody else, or the daemon accepts any helper or isn't signed the way the helper demands.
//
//   node .github/scripts/check-release-app.mjs <path to Mainframe.app>
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HELPER_ID = 'ro.qlan.mainframe.computer-helper';
// Compiled in only where the helper accepts any daemon (Sources/ComputerHelper/main.swift).
const DEVELOPMENT_MARK = 'a build that accepts any daemon must have the development bundle ID';
// The same for a daemon that accepts any helper (crates/mainframe-computer/src/peer.rs).
const DAEMON_DEVELOPMENT_MARK = 'this build accepts any process as the computer helper';
// The helper refuses a daemon that has one of these (HelperCore/Server/PeerCheck.swift).
const OPENS_THE_RUNTIME = [
  'com.apple.security.get-task-allow',
  'com.apple.security.cs.allow-dyld-environment-variables',
  'com.apple.security.cs.disable-library-validation',
];

export function parseSignature(text) {
  const field = (name) => text.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  const team = field('TeamIdentifier');
  return {
    identifier: field('Identifier'),
    team: team === 'not set' ? undefined : team,
    isDeveloperId: field('Authority')?.startsWith('Developer ID Application:') ?? false,
    isHardened: /flags=0x[0-9a-f]+\([^)]*\bruntime\b/.test(text),
    isTimestamped: field('Timestamp') !== undefined,
  };
}

function signatureProblems(name, identifier, team, { isValid, signature, entitlements }) {
  if (!isValid) return [`${name} is not signed, or its signature is broken`];
  const problems = [];
  if (signature.identifier !== identifier) {
    problems.push(`${name} has the identifier ${signature.identifier}, not ${identifier}`);
  }
  if (!signature.isDeveloperId) problems.push(`${name} is not signed with a Developer ID`);
  if (!team || signature.team !== team) {
    problems.push(`${name} is signed by team ${signature.team ?? 'none'}, Mainframe by ${team ?? 'none'}`);
  }
  if (!signature.isHardened) problems.push(`${name} doesn't use the hardened runtime`);
  if (!signature.isTimestamped) problems.push(`${name} has no secure timestamp`);
  for (const key of OPENS_THE_RUNTIME) {
    if (entitlements[key]) problems.push(`${name} has the entitlement ${key}`);
  }
  return problems;
}

/** macOS doesn't open an app whose entitlements its profile doesn't cover. */
function profileProblems({ profile, entitlements }, team, now) {
  const appId = `${team}.${HELPER_ID}`;
  const groups = entitlements['keychain-access-groups'];
  if (!profile) return groups ? ['the helper has a keychain group but no provisioning profile'] : [];
  const problems = [];
  if (profile.appId !== appId) problems.push(`the helper's profile is for ${profile.appId}, not ${appId}`);
  if (!profile.isDeveloperId) problems.push("the helper's profile is not a Developer ID profile");
  if (!(Date.parse(profile.expires) > now)) problems.push(`the helper's profile ended on ${profile.expires}`);
  if (entitlements['com.apple.application-identifier'] !== appId || !groups?.includes(appId)) {
    problems.push("the helper isn't signed with its profile's entitlements");
  }
  return problems;
}

/** Anything more would weaken the one process that may touch other apps. */
function entitlementProblems({ entitlements }, team) {
  const appId = `${team}.${HELPER_ID}`;
  const allowed = {
    'com.apple.application-identifier': appId,
    'com.apple.developer.team-identifier': team,
    'keychain-access-groups': [appId],
  };
  return Object.entries(entitlements)
    .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(allowed[key]))
    .map(([key, value]) => `the helper has the entitlement ${key} = ${JSON.stringify(value)}`);
}

export function findProblems({ team, helper, daemon }, now = Date.now()) {
  const problems = daemon
    ? signatureProblems('the daemon', 'mainframe-daemon', team, daemon)
    : ['the daemon is missing'];
  if (daemon?.acceptsAnyHelper) problems.push('the daemon is a development build');
  if (!helper) return [...problems, 'the Computer Use helper is missing'];
  if (helper.acceptsAnyDaemon) problems.push('the helper is a development build');
  problems.push(...signatureProblems('the helper', HELPER_ID, team, helper));
  return [...problems, ...entitlementProblems(helper, team), ...profileProblems(helper, team, now)];
}

const run = (command, args, input) => spawnSync(command, args, { encoding: 'utf8', input });

function entitlementsOf(path) {
  const { stdout } = run('codesign', ['-d', '--entitlements', '-', '--xml', path]);
  const json = stdout && run('plutil', ['-convert', 'json', '-o', '-', '-'], stdout);
  return json && json.status === 0 ? JSON.parse(json.stdout) : {};
}

function readCode(path) {
  return {
    isValid: run('codesign', ['--verify', '--strict', path]).status === 0,
    signature: parseSignature(run('codesign', ['-dvvv', path]).stderr),
    entitlements: entitlementsOf(path),
  };
}

function readProfile(path) {
  if (!existsSync(path)) return undefined;
  const plist = run('security', ['cms', '-D', '-i', path]).stdout;
  const value = (key) => {
    const { status, stdout } = run('plutil', ['-extract', key, 'raw', '-o', '-', '-'], plist);
    return status === 0 ? stdout.trim() : undefined;
  };
  return {
    appId: value('Entitlements.com\\.apple\\.application-identifier'),
    isDeveloperId: value('ProvisionsAllDevices') === 'true',
    expires: value('ExpirationDate'),
  };
}

function readApp(app) {
  const daemon = join(app, 'Contents/MacOS/mainframe-daemon');
  const helper = join(app, 'Contents/Helpers/Mainframe Computer Use.app');
  const binary = join(helper, 'Contents/MacOS/ComputerHelper');
  return {
    team: readCode(app).signature.team,
    daemon: existsSync(daemon)
      ? { ...readCode(daemon), acceptsAnyHelper: readFileSync(daemon).includes(DAEMON_DEVELOPMENT_MARK) }
      : undefined,
    helper: existsSync(binary)
      ? {
          ...readCode(helper),
          acceptsAnyDaemon: readFileSync(binary).includes(DEVELOPMENT_MARK),
          profile: readProfile(join(helper, 'Contents/embedded.provisionprofile')),
        }
      : undefined,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [app] = process.argv.slice(2);
  if (!app || !existsSync(app)) throw new Error(`No app at ${app}`);
  const found = readApp(app);
  const problems = findProblems(found);
  for (const problem of problems) console.error(`::error::${problem}`);
  if (problems.length > 0) process.exit(1);
  const always = found.helper.profile ? 'can always allow an app' : 'has no profile, so it offers no "Always allow"';
  console.log(`The Computer Use helper is signed by ${found.team} and ${always}.`);
}
