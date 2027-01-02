import type { IpcMainInvokeEvent, WebContents } from 'electron';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { callsFrom } from './ipc';

const APP = 'tauri://localhost/index.html';
type Listener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;

function setUp(address = APP) {
  const listeners = new Map<string, Listener>();
  const mainFrame = { url: address, parent: null };
  const contents = { mainFrame, ipc: { handle: (name: string, on: Listener) => listeners.set(name, on) } };
  const run = vi.fn((word: string) => word.length);
  callsFrom(contents as unknown as WebContents)('count', z.tuple([z.string()]), run);
  const call = (from: object, ...args: unknown[]) => {
    const event: unknown = { sender: contents, senderFrame: mainFrame, ...from };
    return listeners.get('count')!(event as IpcMainInvokeEvent, ...args);
  };
  return { call, run, mainFrame };
}

it('answers the top frame of the app', () => {
  expect(setUp().call({}, 'four')).toBe(4);
});

it.each([
  ['a frame inside the app', (top: object) => ({ senderFrame: { url: APP, parent: top } })],
  ['a frame that is gone', () => ({ senderFrame: null })],
  ['another window', () => ({ sender: {} })],
])('refuses %s', (_who, event) => {
  const { call, run, mainFrame } = setUp();
  expect(() => call(event(mainFrame), 'four')).toThrow('not for this page');
  expect(run).not.toHaveBeenCalled();
});

it.each(['https://example.test/', 'tauri://localhost.example.test/', 'tauri://localhost:1/', 'about:blank', ''])(
  'refuses its own window while that shows %s',
  (address) => {
    const { call, run } = setUp(address);
    expect(() => call({}, 'four')).toThrow('not for this page');
    expect(run).not.toHaveBeenCalled();
  },
);

it.each([[[]], [[4]], [['four', 'more']], [[{ length: 4 }]]])('refuses the arguments %j', (args) => {
  const { call, run } = setUp();
  expect(() => call({}, ...args)).toThrow('Wrong arguments for count');
  expect(run).not.toHaveBeenCalled();
});
