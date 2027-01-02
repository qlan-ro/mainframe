import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { daemonPort, profileFolder } from './profile';

let home: string;
let appData: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'mf-profile-'));
  appData = join(home, 'Library/Application Support');
  mkdirSync(join(appData, 'ro.qlan.mainframe'), { recursive: true });
  mkdirSync(join(home, '.mainframe'));
});
afterEach(() => rmSync(home, { recursive: true }));

const local = (folder?: string) => () =>
  profileFolder(false, { MAINFRAME_ELECTRON_PROFILE: folder }, { home, appData });

it('keeps a release in its own folder, whatever the environment says', () => {
  const env = { MAINFRAME_ELECTRON_PROFILE: '/tmp/elsewhere' };
  expect(profileFolder(true, env, { home, appData })).toBe(join(appData, 'ro.qlan.mainframe/electron'));
});

it('takes the folder a local build is given', () => {
  expect(local(join(home, 'try'))()).toBe(join(home, 'try'));
});

it('starts no local build without a folder of its own', () => {
  expect(local()).toThrow('MAINFRAME_ELECTRON_PROFILE');
  expect(local('')).toThrow('MAINFRAME_ELECTRON_PROFILE');
  expect(local('relative/folder')).toThrow('MAINFRAME_ELECTRON_PROFILE');
});

it('keeps a local build out of the folders of the installed app', () => {
  symlinkSync(join(home, '.mainframe'), join(home, 'link'));
  for (const folder of [
    join(appData, 'ro.qlan.mainframe'),
    join(appData, 'ro.qlan.mainframe/electron'),
    join(home, '.mainframe/new'),
    join(home, 'try/../.mainframe'),
    join(home, 'link/new/deeper'),
  ])
    expect(local(folder), folder).toThrow('installed app');
});

it('connects only to a daemon the developer started, and never to the installed one', () => {
  const env = { MAINFRAME_EXTERNAL_DAEMON: '1', DAEMON_PORT: '31500' };
  expect(daemonPort(env)).toBe(31500);
  expect(() => daemonPort({ ...env, MAINFRAME_EXTERNAL_DAEMON: undefined })).toThrow('MAINFRAME_EXTERNAL_DAEMON');
  for (const port of [undefined, '', '0', '31415', '031415', '70000', '31500x', '3.1e4'])
    expect(() => daemonPort({ ...env, DAEMON_PORT: port }), port).toThrow();
});
