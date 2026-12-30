import { expect, it } from 'vitest';
import type { ComputerState, ComputerStopReason } from '@qlan-ro/mainframe-types';
import { approveText, computerNotice, createReadEndings } from '../../src/computer/notice';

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

it('names what waits on the Mac, not the app in use, while one press needs an approval', () => {
  const active: ComputerState = { state: 'active', app: { name: 'Mail', bundleId: 'm' }, mode: 'seeAndControl' };
  const text = (state: ComputerState) => {
    const notice = computerNotice(state);
    return notice?.kind === 'waiting' ? approveText(notice.question, 'the Mac’s', notice.app) : notice?.kind;
  };
  expect(text({ state: 'waitingForApproval' })).toBe('Approve an app on the Mac’s screen');
  expect(text({ ...active, pressWaiting: true })).toBe('Approve one press in Mail on the Mac’s screen');
  expect(text(active)).toBe('active');
});

it('still says that it stopped for a reason a newer daemon sends', () => {
  const state: ComputerState = { state: 'stopped', reason: 'appFlewAway' as ComputerStopReason };
  expect(computerNotice(state)).toEqual({ kind: 'ended', text: 'The agent lost its app' });
});

it.each<[ComputerStopReason, string | undefined, string]>([
  ['screenLocked', 'Pantry', 'The Mac was locked, so the agent lost Pantry'],
  ['screenLocked', undefined, 'The Mac was locked when it asked for an app'],
  ['appQuit', 'Pantry', 'Pantry quit, so the agent lost it'],
  ['person', 'Pantry', 'You pressed Stop, so the agent lost Pantry'],
  ['person', undefined, 'You pressed Stop when it asked for an app'],
  ['notAnswered', undefined, 'Nobody answered when it asked for an app'],
])('says why the agent has no app after %s with %s', (reason, app, text) => {
  expect(computerNotice({ state: 'stopped', reason, app })).toEqual({ kind: 'ended', text });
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

  endings.dismiss('chat', computerNotice(locked));
  endings.undo('chat');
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
