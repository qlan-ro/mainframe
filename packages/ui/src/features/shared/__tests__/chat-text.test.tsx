import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Segmented } from '@/components/ui/segmented';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { useChatTextEffect, useChatTextSetting } from '../chat-text';

const openReview = vi.fn();

function Control() {
  useShortcutDispatcher();
  useChatTextEffect();
  useShortcutAction('app.review', openReview);
  const { label, description, options, current, onSelect } = useChatTextSetting();
  return (
    <>
      <Segmented label={label} options={options} value={current} onChange={onSelect} />
      <p>{description}</p>
      <textarea />
    </>
  );
}

const onPlatform = (platform: string) => vi.stubGlobal('navigator', { ...navigator, platform });
const selected = (label: string) => expect(screen.getByRole('radio', { name: label })).toBeChecked();

beforeEach(() => openReview.mockClear());

afterEach(() => {
  act(() => useKeybindingsStore.setState({ overrides: {} }));
  vi.unstubAllGlobals();
});

it.each([
  ['MacIntel', 'Meta', '⌘+ and ⌘−', '⌘0'],
  ['Win32', 'Control', 'Ctrl++ and Ctrl+−', 'Ctrl+0'],
])('on %s changes the size with %s and names those keys, also while typing', async (platform, mod, change, reset) => {
  onPlatform(platform);
  const user = userEvent.setup();
  render(<Control />);
  expect(screen.getByText(new RegExp('Use .* to change it'))).toHaveTextContent(
    `Use ${change} to change it or ${reset} to reset.`,
  );
  await user.click(screen.getByRole('textbox'));
  await user.keyboard('-=0');
  selected('Normal');
  await user.keyboard(`{${mod}>}={/${mod}}`);
  selected('Large');
  await user.keyboard(`{${mod}>}=={/${mod}}`);
  selected('Larger');
  await user.keyboard(`{${mod}>}-{/${mod}}`);
  selected('Large');
  await user.keyboard(`{${mod}>}0{/${mod}}`);
  selected('Normal');
  expect(screen.getByRole('textbox')).toHaveValue('-=0');
});

it.each([
  ['⌘⇧=', { code: 'Equal', key: '+', shiftKey: true }],
  ['the + of a number pad', { code: 'NumpadAdd', key: '+' }],
  ['the + of a German keyboard', { code: 'BracketRight', key: '+' }],
])('takes %s as larger, and nothing with ⌥', (_name, press) => {
  onPlatform('MacIntel');
  render(<Control />);
  fireEvent.keyDown(document.body, { ...press, metaKey: true, altKey: true });
  selected('Normal');
  fireEvent.keyDown(document.body, { ...press, metaKey: true });
  selected('Large');
  fireEvent.keyDown(document.body, { code: 'Digit0', key: '0', metaKey: true });
  selected('Normal');
});

it('leaves ⌘0 to an action the person bound there, and stops naming a key that is gone', () => {
  onPlatform('MacIntel');
  render(<Control />);
  fireEvent.click(screen.getByText('Large'));
  act(() => useKeybindingsStore.setState({ overrides: { 'app.review': { code: 'Digit0', mod: true } } }));
  fireEvent.keyDown(document.body, { code: 'Digit0', key: '0', metaKey: true });
  expect(openReview).toHaveBeenCalledOnce();
  selected('Large');
  act(() => useKeybindingsStore.setState({ overrides: { 'chat.text-reset': null } }));
  expect(screen.getByText(/to change it\.$/)).toBeInTheDocument();
  fireEvent.keyDown(document.body, { code: 'Digit0', key: '0', metaKey: true });
  selected('Large');
});
