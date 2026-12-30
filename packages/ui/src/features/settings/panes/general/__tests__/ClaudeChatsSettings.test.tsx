import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ClaudeChatsSettings } from '../ClaudeChatsSettings';

afterEach(() => void vi.restoreAllMocks());

/** A worker whose Claude settings hold `keepDays`, and refuse a change with `refusal`. */
function worker(keepDays: number, refusal?: string) {
  const saved: unknown[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (init?.method !== 'PUT') {
      const bytes = String(url).includes('size') ? 2_800_000_000 : null;
      return Response.json({ success: true, data: { keepDays, bytes } });
    }
    if (refusal) return Response.json({ success: false, error: refusal }, { status: 409 });
    saved.push(JSON.parse(String(init.body)));
    return Response.json({ success: true });
  });
  render(<ClaudeChatsSettings port={1} />);
  return saved;
}

async function choose(name: RegExp) {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Keep Claude’s sessions' }));
  await userEvent.click(await screen.findByRole('option', { name }));
}

it('says what the rule does and takes, and saves another one', async () => {
  const saved = worker(30);
  expect(await screen.findByText('A session goes 30 days after its last use. They take 2.8 GB now.')).toBeVisible();
  await choose(/^Always/);
  await waitFor(() => expect(saved).toEqual([{ keepDays: 36_500 }]));
  expect(await screen.findByText('No session goes by itself. They take 2.8 GB now.')).toBeVisible();
});

it('asks for a choice when Claude’s own number can’t be used', async () => {
  const saved = worker(0);
  expect(await screen.findByText(/^The number in Claude’s settings isn’t valid\./)).toBeVisible();
  expect(screen.queryByText(/0 (years|days)/)).toBeNull();
  await choose(/^1 year/);
  await waitFor(() => expect(saved).toEqual([{ keepDays: 365 }]));
});

it('keeps a number written by hand in view, and says why a change was refused', async () => {
  worker(90, 'Claude’s settings.json isn’t valid, so it was left as it is');
  expect(await screen.findByRole('combobox')).toHaveTextContent('90 days');
  await choose(/^1 year/);
  expect(await screen.findByText(/isn’t valid/)).toBeVisible();
  expect(screen.getByRole('combobox')).toHaveTextContent('90 days');
});
