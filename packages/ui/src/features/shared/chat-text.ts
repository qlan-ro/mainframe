import { useEffect } from 'react';
import { create } from 'zustand';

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

function handleKey(event: KeyboardEvent) {
  if (!event.metaKey || event.altKey || event.ctrlKey || event.isComposing || event.defaultPrevented) return;
  const plus = event.key === '+' || event.key === '=';
  if (!plus && event.key !== '-' && event.key !== '0') return;
  event.preventDefault();
  event.stopPropagation();
  const index = options.findIndex((item) => item.id === useSize.getState().size);
  const next = event.key === '0' ? 0 : index + (plus ? 1 : -1);
  const option = options[next];
  if (option) select(option.id);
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
  useEffect(() => {
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, []);
}

export function useChatTextSetting() {
  const current = useSize((s) => s.size);
  return {
    label: 'Chat text',
    description: 'Only the conversation and message box. Use ⌘+ and ⌘− to change it or ⌘0 to reset.',
    options,
    current,
    prefix: 'settings-chat-text',
    onSelect: select,
  };
}
