import { describe, it, expect } from 'vitest';
import { pushTargetChatId } from '../push-target';

describe('pushTargetChatId', () => {
  it('opens the chat that raised a delegated-task permission', () => {
    expect(pushTargetChatId({ chatId: 'parent_1', taskChatId: 'child_1' })).toBe('child_1');
  });

  it('opens the chat itself for an ordinary push', () => {
    expect(pushTargetChatId({ chatId: 'chat_1' })).toBe('chat_1');
  });

  it('ignores an empty or non-string taskChatId', () => {
    expect(pushTargetChatId({ chatId: 'chat_1', taskChatId: '' })).toBe('chat_1');
    expect(pushTargetChatId({ chatId: 'chat_1', taskChatId: 7 })).toBe('chat_1');
  });

  it('has no target without a chat id', () => {
    expect(pushTargetChatId({})).toBeNull();
    expect(pushTargetChatId(undefined)).toBeNull();
    expect(pushTargetChatId({ chatId: 42 })).toBeNull();
  });
});
