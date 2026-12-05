import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_ENTRIES, anyOpen, disclosureKey, retainedKey, useDisclosureStore } from '../disclosure';

const state = () => useDisclosureStore.getState();

describe('disclosure store', () => {
  beforeEach(() => state().reset());

  it('keeps a choice per chat and item', () => {
    state().setValues([retainedKey('chat-a', 'tool-1', 'card')], true);

    expect(state().values[retainedKey('chat-a', 'tool-1', 'card')]).toBe(true);
    expect(state().values[retainedKey('chat-b', 'tool-1', 'card')]).toBeUndefined();
    expect(state().values[retainedKey('chat-a', 'tool-1', 'all')]).toBeUndefined();
  });

  it('forgets the oldest choices past its bound, and a touched choice counts as new', () => {
    const first = retainedKey('chat', 'item-0', 'card');
    state().setValues([first], true);
    for (let i = 1; i < MAX_ENTRIES; i++) state().setValues([retainedKey('chat', `item-${i}`, 'card')], true);
    state().setValues([first], false);
    state().setValues([retainedKey('chat', 'newest', 'card')], true);

    expect(Object.keys(state().values)).toHaveLength(MAX_ENTRIES);
    expect(state().values[first]).toBe(false);
    expect(state().values[retainedKey('chat', 'item-1', 'card')]).toBeUndefined();
    expect(state().values[retainedKey('chat', 'newest', 'card')]).toBe(true);
  });

  it('forgets one chat on leaving it and everything on a server switch', () => {
    state().setValues([retainedKey('chat-a', 'x', 'card'), retainedKey('chat-b', 'x', 'card')], true);

    state().clearChat('chat-a');
    expect(Object.keys(state().values)).toEqual([retainedKey('chat-b', 'x', 'card')]);

    state().reset();
    expect(state().values).toEqual({});
  });

  it('does not mistake a chat whose id starts with another chat id for it', () => {
    state().setValues([retainedKey('chat-1', 'x', 'card'), retainedKey('chat-10', 'x', 'card')], true);

    state().clearChat('chat-1');

    expect(Object.keys(state().values)).toEqual([retainedKey('chat-10', 'x', 'card')]);
  });

  describe('Compact rows and turns', () => {
    it('calls a merged row open when any member is, and toggling sets them all', () => {
      const keys = [disclosureKey('chat', [], 'm1', 'tool:a'), disclosureKey('chat', [], 'm1', 'tool:b')];
      state().setValues([keys[1]!], true);
      expect(anyOpen(state().values, keys)).toBe(true);

      state().setValues(keys, false);
      expect(anyOpen(state().values, keys)).toBe(false);
    });

    it('keeps equal call ids apart across chats and subagents', () => {
      expect(disclosureKey('a', [], 'm', 'tool:1')).not.toBe(disclosureKey('b', [], 'm', 'tool:1'));
      expect(disclosureKey('a', [], 'm', 'tool:1')).not.toBe(disclosureKey('a', ['agent'], 'm', 'tool:1'));
    });

    it("forgets a chat's rows, turn choices and unreliable-turn marks together", () => {
      state().setValues([disclosureKey('chat-a', [], 'm', 'tool:1'), disclosureKey('chat-b', [], 'm', 'tool:1')], true);
      state().setTurn('chat-a|turn', 'open');
      state().setTurn('chat-b|turn', 'closed');
      state().invalidate(['chat-a|turn', 'chat-b|turn']);

      state().clearChat('chat-a');

      expect(Object.keys(state().values)).toEqual([disclosureKey('chat-b', [], 'm', 'tool:1')]);
      expect(state().turns).toEqual({ 'chat-b|turn': 'closed' });
      expect(state().invalid).toEqual({ 'chat-b|turn': true });
    });

    it('bounds turn choices too', () => {
      for (let i = 0; i <= MAX_ENTRIES; i++) state().setTurn(`chat|turn-${i}`, 'open');

      expect(Object.keys(state().turns)).toHaveLength(MAX_ENTRIES);
      expect(state().turns['chat|turn-0']).toBeUndefined();
    });
  });
});
