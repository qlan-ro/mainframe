import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Switch } from '@/components/ui/switch';
import { SettingRow } from './SettingRow';

it('toggles once across the row and leaves links and text selection alone', () => {
  const change = vi.fn();
  render(
    <div role="tabpanel" tabIndex={0}>
      <SettingRow
        label="Read aloud"
        htmlFor="voice"
        description={
          <>
            <span>Speak replies</span>
            <a href="#help">Help</a>
          </>
        }
      >
        <Switch id="voice" onCheckedChange={change} />
      </SettingRow>
    </div>,
  );
  const text = screen.getByText('Speak replies');
  fireEvent.click(text);
  expect(screen.getByRole('switch')).toBeChecked();
  fireEvent.click(text.closest('[data-setting-row]')!);
  fireEvent.click(screen.getByText('Read aloud'));
  fireEvent.click(screen.getByRole('switch'));
  fireEvent.click(screen.getByRole('link'));
  window.getSelection()!.selectAllChildren(text);
  fireEvent.click(text);
  window.getSelection()!.removeAllRanges();
  expect(change.mock.calls.flat()).toEqual([true, false, true, false]);
});
