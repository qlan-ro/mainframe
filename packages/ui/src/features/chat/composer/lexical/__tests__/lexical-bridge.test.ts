import { expect, it, vi } from 'vitest';
import { createLexicalComposerBridge } from '../lexical-bridge';

const REQUEST = { char: '@', item: { id: 'a.ts', type: 'file', label: 'a.ts' }, directive: '@a.ts', appendSpace: true };

it('routes picks, mentions and focus to the field attached last, whatever an older one detaches', () => {
  const bridge = createLexicalComposerBridge();
  expect(bridge.insertPick(REQUEST)).toBe(false);

  const detachOld = bridge.attach({
    insertPick: () => false,
    focus: () => {},
    openMention: () => {},
    selectedRange: () => undefined,
    caret: () => undefined,
    placeCaret: () => {},
  });
  const field = {
    insertPick: vi.fn(() => true),
    focus: vi.fn(),
    openMention: vi.fn(),
    selectedRange: () => undefined,
    caret: () => undefined,
    placeCaret: vi.fn(),
  };
  bridge.attach(field);
  detachOld();

  expect(bridge.insertPick(REQUEST)).toBe(true);
  bridge.openMention();
  bridge.focus();
  expect(field.insertPick).toHaveBeenCalledExactlyOnceWith(REQUEST);
  expect(field.openMention).toHaveBeenCalledOnce();
  expect(field.focus).toHaveBeenCalledOnce();
});

it('notifies subscribers only when the masked text changes', () => {
  const bridge = createLexicalComposerBridge();
  const listener = vi.fn();
  bridge.subscribe(listener);

  bridge.setMaskedText('see       ');
  bridge.setMaskedText('see       ');

  expect(listener).toHaveBeenCalledOnce();
  expect(bridge.getMaskedText()).toBe('see       ');
});
