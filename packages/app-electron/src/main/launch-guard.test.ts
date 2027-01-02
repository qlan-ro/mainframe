import { expect, it } from 'vitest';
import { dropIgnored, refusedStart } from './launch-guard';

it.each([
  ['--remote-debugging-port=9222', '--remote-debugging-port'],
  ['-remote-debugging-port=9222', '-remote-debugging-port'],
  ['--Remote-Debugging-Port=9222', '--Remote-Debugging-Port'],
  ['--remote-debugging-pipe', '--remote-debugging-pipe'],
  ['--no-sandbox', '--no-sandbox'],
  ['--inspect', '--inspect'],
  ['--inspect-brk=0', '--inspect-brk'],
  ['--js-flags=--expose-gc', '--js-flags'],
  ['--renderer-cmd-prefix=/bin/sh', '--renderer-cmd-prefix'],
  ['--user-data-dir=/tmp/x', '--user-data-dir'],
  ['--use-mock-keychain', '--use-mock-keychain'],
  ['--', '--'],
  ['/tmp/other-app', 'an argument'],
  ['', 'an argument'],
])('ends for the option %s', (option, named) => {
  expect(refusedStart([option], {})).toBe(named);
});

it.each(['ELECTRON_RUN_AS_NODE', 'ELECTRON_ENABLE_LOGGING', 'ELECTRON_LOG_FILE', 'ELECTRON_NO_ASAR', 'electron_x'])(
  'ends for the variable %s, also when it is empty',
  (name) => {
    expect(refusedStart([], { [name]: '' })).toBe(name);
  },
);

it('starts without options, also for someone who installs Electron or sets Node options', () => {
  const env = {
    PATH: '/usr/bin',
    ELECTRON_MIRROR: 'https://mirror.test/',
    ELECTRON_BUILDER_CACHE: '/x',
    NODE_OPTIONS: '--require=/x.js',
  };
  expect(refusedStart([], env)).toBeNull();
});

it('takes away what would reach the processes of the app', () => {
  const env = { PATH: '/usr/bin', NODE_OPTIONS: '--require=/x.js', SSLKEYLOGFILE: '/tmp/keys' };
  dropIgnored(env);
  expect(env).toEqual({ PATH: '/usr/bin' });
});
