import assert from 'node:assert/strict';
import test from 'node:test';
import { findProblems, parseSignature } from './check-release-app.mjs';

const TEAM = 'ABCDE12345';
const NOW = Date.parse('2027-01-01T00:00:00Z');

/** What `codesign -dvvv` prints for a release. */
const signed = (
  identifier,
  { team = TEAM, flags = '0x10000(runtime)', timestamp = 'Timestamp=1 Jan 2027 at 00:00:00\n' } = {},
) =>
  `Executable=/tmp/x\nIdentifier=${identifier}\nFormat=Mach-O thin (arm64)\n` +
  `CodeDirectory v=20500 size=125340 flags=${flags} hashes=3906+7 location=embedded\nSignature size=8974\n` +
  `Authority=Developer ID Application: Example (${team})\nAuthority=Developer ID Certification Authority\n` +
  `Authority=Apple Root CA\n${timestamp}Info.plist=not bound\nTeamIdentifier=${team}\n`;

const AD_HOC =
  'Identifier=ro.qlan.mainframe.computer-helper\nCodeDirectory v=20500 size=1 flags=0x10002(adhoc,runtime) hashes=1+7\n' +
  'Signature=adhoc\nTeamIdentifier=not set\n';

const code = (text, over = {}) => ({ isValid: true, signature: parseSignature(text), entitlements: {}, ...over });
const HELPER = 'ro.qlan.mainframe.computer-helper';
const helper = (over) => ({ ...code(signed(HELPER)), acceptsAnyDaemon: false, ...over });
const release = (over = {}) => ({ team: TEAM, daemon: code(signed('mainframe-daemon')), helper: helper(), ...over });

const APP_ID = `${TEAM}.${HELPER}`;
const profile = { appId: APP_ID, isDeveloperId: true, expires: '2044-01-01T00:00:00Z' };
const entitlements = {
  'com.apple.application-identifier': APP_ID,
  'com.apple.developer.team-identifier': TEAM,
  'keychain-access-groups': [APP_ID],
};
const CAMERA = 'com.apple.security.device.camera';
const NO_VALIDATION = 'com.apple.security.cs.disable-library-validation';

test('a release passes with and without a profile', () => {
  assert.deepEqual(findProblems(release(), NOW), []);
  assert.deepEqual(findProblems(release({ helper: helper({ profile, entitlements }) }), NOW), []);
});

const refused = {
  'no helper': [{ helper: undefined }, /helper is missing/],
  'a development build': [{ helper: helper({ acceptsAnyDaemon: true }) }, /development build/],
  'the development bundle ID': [{ helper: helper(code(signed(`${HELPER}.dev`))) }, /identifier/],
  'an unsigned helper': [{ helper: helper({ isValid: false }) }, /not signed/],
  'an ad hoc helper': [{ helper: helper(code(AD_HOC)) }, /not signed with a Developer ID/],
  'a helper of another team': [{ helper: helper(code(signed(HELPER, { team: 'ZZZZZ99999' }))) }, /team ZZZZZ99999/],
  'an unsigned app': [{ team: undefined }, /Mainframe by none/],
  'a helper without a timestamp': [{ helper: helper(code(signed(HELPER, { timestamp: '' }))) }, /timestamp/],
  'a daemon under another name': [
    { daemon: code(signed('mainframe-daemon-aarch64')) },
    /the daemon has the identifier/,
  ],
  'a daemon without the hardened runtime': [
    { daemon: code(signed('mainframe-daemon', { flags: '0x0(none)' })) },
    /hardened/,
  ],
  'a daemon a debugger can open': [
    { daemon: code(signed('mainframe-daemon'), { entitlements: { 'com.apple.security.get-task-allow': true } }) },
    /get-task-allow/,
  ],
  'a daemon that loads foreign libraries': [
    { daemon: code(signed('mainframe-daemon'), { entitlements: { [NO_VALIDATION]: true } }) },
    /the daemon has the entitlement .*library-validation/,
  ],
  'a daemon that accepts any helper': [
    { daemon: code(signed('mainframe-daemon'), { acceptsAnyHelper: true }) },
    /the daemon is a development build/,
  ],
  'a helper with an entitlement of no use to it': [
    { helper: helper({ profile, entitlements: { ...entitlements, [CAMERA]: true } }) },
    /the helper has the entitlement .*camera/,
  ],
  'a keychain group that others are in': [
    { helper: helper({ profile, entitlements: { ...entitlements, 'keychain-access-groups': [APP_ID, `${TEAM}.*`] } }) },
    /the helper has the entitlement keychain-access-groups/,
  ],
  'a profile of another app': [
    { helper: helper({ entitlements, profile: { ...profile, appId: `${TEAM}.com.example` } }) },
    /profile is for/,
  ],
  'a development profile': [
    { helper: helper({ entitlements, profile: { ...profile, isDeveloperId: false } }) },
    /Developer ID profile/,
  ],
  'a profile that ended': [
    { helper: helper({ entitlements, profile: { ...profile, expires: '2026-01-01T00:00:00Z' } }) },
    /ended/,
  ],
  'a profile the signature ignores': [{ helper: helper({ profile }) }, /profile's entitlements/],
  'a keychain group without a profile': [{ helper: helper({ entitlements }) }, /no provisioning profile/],
};

for (const [name, [over, message]] of Object.entries(refused)) {
  test(`refuses ${name}`, () => assert.match(findProblems(release(over), NOW).join('\n'), message));
}
