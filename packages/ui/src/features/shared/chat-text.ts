import { useEffect } from 'react';
import { create } from 'zustand';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';

const storageKey = 'mf-chat-text';
const sizes = { normal: '0.875rem', large: '1rem', larger: '1.125rem' };
type Size = keyof typeof sizes;
const options = (Object.keys(sizes) as Size[]).map((id) => ({
  id,
  label: id[0]!.toUpperCase() + id.slice(1),
  testId: 'settings-chat-text-' + id,
}));

function readSize(): Size {
  try {
    const value = localStorage.getItem(storageKey);
    if (value === 'large' || value === 'larger') return value;
  } catch {
    return 'normal';
  }
  return 'normal';
}

const useSize = create<{ size: Size }>(() => ({ size: readSize() }));

function select(size: Size) {
  useSize.setState({ size });
  try {
    localStorage.setItem(storageKey, size);
  } catch {
    // Private windows can still change text for this session.
  }
}

function step(by: 1 | -1) {
  const next = options[options.findIndex((item) => item.id === useSize.getState().size) + by];
  if (next) select(next.id);
}

/** Names the keys as they are bound now. */
function describeKeys() {
  const [larger, smaller, reset] = [
    chordHint('chat.text-larger'),
    chordHint('chat.text-smaller'),
    chordHint('chat.text-reset'),
  ];
  const change = [larger, smaller].filter(Boolean).join(' and ');
  const uses = [change && `${change} to change it`, reset && `${reset} to reset`].filter(Boolean).join(' or ');
  return 'Only the conversation and message box.' + (uses && ` Use ${uses}.`);
}

export function useChatTextEffect() {
  const size = useSize((s) => s.size);
  useEffect(() => {
    const style = document.documentElement.style;
    style.setProperty('--chat-text', sizes[size]);
    return () => {
      style.removeProperty('--chat-text');
    };
  }, [size]);
  useShortcutAction('chat.text-larger', () => step(1));
  useShortcutAction('chat.text-smaller', () => step(-1));
  useShortcutAction('chat.text-reset', () => select('normal'));
}

export function useChatTextSetting() {
  const current = useSize((s) => s.size);
  const description = useKeybindingsStore(describeKeys);
  return {
    label: 'Chat text',
    description,
    options,
    current,
    prefix: 'settings-chat-text',
    onSelect: select,
  };
}
