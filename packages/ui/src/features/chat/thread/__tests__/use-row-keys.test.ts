import { expect, it } from 'vitest';
import { carryRowKeys, type KeyedRow } from '../use-row-keys';

const user = (id: string): KeyedRow => ({ id, user: true });
const reply = (id: string): KeyedRow => ({ id, user: false });
const NONE: ReadonlyMap<string, string> = new Map();
const entries = (keys: ReadonlyMap<string, string>) => Object.fromEntries(keys);

it('gives the confirmed message the key of the pending bubble that left', () => {
  const before = [user('u1'), reply('a1'), user('local:c1')];
  const keys = carryRowKeys(before, NONE, [user('u1'), reply('a1'), user('u2')]);
  expect(entries(keys)).toEqual({ u2: 'local:c1' });
});

it('keeps that key for as long as the message has a row, and returns the same map while nothing changes', () => {
  const first = [user('u1'), user('u2')];
  const keys = new Map([['u2', 'local:c1']]);
  const next = carryRowKeys(first, keys, [user('u1'), user('u2'), reply('a2')]);
  expect(next).toBe(keys);
  expect(entries(carryRowKeys([user('u1'), user('u2'), reply('a2')], next, [reply('a2')]))).toEqual({});
});

it('pairs several bubbles with several confirmed messages oldest first', () => {
  const before = [user('u1'), user('local:c1'), user('local:c2')];
  const keys = carryRowKeys(before, NONE, [user('u1'), user('u2'), user('u3')]);
  expect(entries(keys)).toEqual({ u2: 'local:c1', u3: 'local:c2' });
});

it('leaves alone a page of older messages that lands as a bubble leaves', () => {
  const before = [user('u5'), reply('a5'), user('local:c1')];
  const keys = carryRowKeys(before, NONE, [user('u3'), reply('a3'), user('u5'), reply('a5'), user('u6')]);
  expect(entries(keys)).toEqual({ u6: 'local:c1' });
});

it('pairs nothing when no bubble left, when a bubble left alone, or when the new row is not the user’s', () => {
  expect(entries(carryRowKeys([user('u1')], NONE, [user('u1'), user('u2')]))).toEqual({});
  expect(entries(carryRowKeys([user('u1'), user('local:c1')], NONE, [user('u1')]))).toEqual({});
  expect(entries(carryRowKeys([user('u1'), user('local:c1')], NONE, [user('u1'), reply('a1')]))).toEqual({});
});

it('gives a bubble that comes back its own key again', () => {
  const keys = new Map([['u2', 'local:c1']]);
  const next = carryRowKeys([user('u1'), user('u2')], keys, [user('u1'), user('u2'), user('local:c1')]);
  expect(entries(next)).toEqual({});
});

it('carries a pending reply item through prompt confirmation, history prepend and the first live batch', () => {
  const assistant = (id: string, standIn = false) => ({ id, user: false, assistant: true, standIn });
  const initial = [user('prior'), user('local:1'), assistant('placeholder-1', true)];
  const confirmed = [user('older'), user('prior'), user('prompt'), assistant('placeholder-2', true)];
  const pending = carryRowKeys(initial, NONE, confirmed, true);
  const live = [user('older'), user('prior'), user('prompt'), assistant('first'), assistant('second')];
  expect(entries(carryRowKeys(confirmed, pending, live, true))).toEqual({
    prompt: 'local:1',
    first: 'placeholder-1',
  });
});
