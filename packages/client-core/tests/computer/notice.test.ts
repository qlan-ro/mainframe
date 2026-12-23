import { expect, it } from 'vitest';
import type { ComputerState, ComputerStopReason } from '@qlan-ro/mainframe-types';
import { computerNotice, createReadEndings } from '../../src/computer/notice';

const quit: ComputerState = { state: 'stopped', reason: 'appQuit' };
const locked: ComputerState = { state: 'stopped', reason: 'screenLocked' };

it('says nothing in a chat that has no app and asks for none', () => {
  const quiet: ComputerState[] = [
    { state: 'off' },
    { state: 'helperMissing' },
    { state: 'permissionMissing', missing: ['screenRecording'] },
    { state: 'ready' },
  ];
  expect(quiet.map(computerNotice)).toEqual(quiet.map(() => null));
});

it('still says that it stopped for a reason a newer daemon sends', () => {
  const state: ComputerState = { state: 'stopped', reason: 'appFlewAway' as ComputerStopReason };
  expect(computerNotice(state)).toEqual({ kind: 'ended', text: expect.stringContaining('Computer Use stopped') });
});

it('shows an ending until it is read, and again once the chat had an app since', () => {
  const endings = createReadEndings();
  const shown = (state: ComputerState) => {
    endings.saw('chat', state);
    const notice = computerNotice(state);
    return notice?.kind === 'ended' && notice.text !== endings.get('chat');
  };
  expect(shown(quit)).toBe(true);
  endings.dismiss('chat', computerNotice(quit));
  endings.saw('chat', undefined);
  expect(shown(quit)).toBe(false);
  expect(shown(locked)).toBe(true);

  shown({ state: 'waitingForApproval' });
  expect(shown(quit)).toBe(true);
});

it('does not take a message sent while the app is in use for having read how it ends', () => {
  const endings = createReadEndings();
  const active: ComputerState = { state: 'active', app: { name: 'Notes', bundleId: 'n' }, mode: 'seeOnly' };
  endings.dismiss('chat', computerNotice(active));
  expect(endings.get('chat')).toBeUndefined();
});
