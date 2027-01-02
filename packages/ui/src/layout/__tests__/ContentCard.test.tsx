import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginBootRestore, decideBootRestore, resetBootRestore } from '@/features/sessions/runtime/boot-restore';
import { OVERLAY_SELECTOR } from '@/lib/host/tauri/page-view/use-preview-occlusion';
import { ContentCard } from '../ContentCard';

beforeEach(() => {
  vi.useFakeTimers();
  resetBootRestore();
});
afterEach(() => vi.useRealTimers());

const renderCard = () =>
  render(
    <>
      <button data-testid="outside" />
      <ContentCard>
        <button data-testid="header-action" />
        <textarea data-testid="composer" data-mf-composer-input />
      </ContentCard>
    </>,
  );

it('covers the card while the last chat is restored, then hands the keyboard to the composer', () => {
  const plain = renderCard();
  expect(screen.queryByTestId('content-card-boot-cover')).toBeNull();
  expect(document.body).toHaveFocus();
  plain.unmount();

  beginBootRestore();
  renderCard();
  const card = screen.getByTestId('content-card');
  const cover = screen.getByTestId('content-card-boot-cover');
  expect(card).toHaveAttribute('data-boot-restoring');
  expect(card).toHaveAttribute('aria-busy', 'true');
  expect(cover).toHaveClass('absolute', 'inset-0', 'bg-background');
  // A web page drawn above the DOM steps aside for it.
  expect(cover.matches(OVERLAY_SELECTOR)).toBe(true);
  // The content is not hidden from the browser: visibility:hidden drops autofocus in WebKit.
  expect(card).not.toHaveClass('invisible');
  expect(screen.getByTestId('header-action').closest('[inert]')).not.toBeNull();

  act(() => decideBootRestore(null));
  expect(screen.queryByTestId('content-card-boot-cover')).toBeNull();
  expect(card).not.toHaveAttribute('data-boot-restoring');
  expect(card).not.toHaveAttribute('aria-busy');
  expect(screen.getByTestId('header-action').closest('[inert]')).toBeNull();
  expect(screen.getByTestId('composer')).toHaveFocus();
});

it('leaves focus where it is when something else already has it', () => {
  beginBootRestore();
  renderCard();
  screen.getByTestId('outside').focus();
  act(() => decideBootRestore(null));
  expect(screen.getByTestId('outside')).toHaveFocus();
});

it.each([
  ['after the rest of the 400 ms', 150, '250ms'],
  ['at once on a late cover', 600, '0ms'],
])('brings the spinner in %s, counted from the hold', (_name, heldMs, delay) => {
  beginBootRestore();
  vi.advanceTimersByTime(heldMs);
  renderCard();
  const spinner = screen.getByTestId('content-card-boot-spinner');
  expect(spinner).toHaveAttribute('data-boot-spinner');
  expect(spinner.style.getPropertyValue('--mf-boot-spinner-delay')).toBe(delay);
});
