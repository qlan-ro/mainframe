import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { auiState, entry, setSessions } from '../../orchestration/__tests__/fixtures';

const thread = vi.hoisted(() => ({ messages: [] as { createdAt: Date }[] }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: object) => unknown) => select({ ...auiState, thread }),
}));

import { TerminalDivider } from '../TerminalDivider';

const at = (time: string) => ({ createdAt: new Date(`2026-11-24T${time}:00Z`) });
function show(importedAt: string | undefined, ...times: string[]) {
  setSessions(entry('c1', { importedAt }));
  thread.messages = times.map(at);
  const { container } = render(
    times.map((time, index) => (
      <div key={time}>
        {time} <TerminalDivider index={index} />
      </div>
    )),
  );
  return container.textContent?.trim().replace(/\s+/g, ' ');
}

beforeEach(() => vi.useFakeTimers({ now: at('12:00').createdAt }));
afterEach(() => vi.useRealTimers());

it('says where a session from the terminal goes on here, and how long ago it was left there', () => {
  expect(show('2026-11-24T11:00:00Z', '09:00', '10:00', '11:30')).toBe('09:00 10:00 From your terminal, 2h ago11:30');
  expect(screen.getByRole('separator')).toHaveAccessibleName('From your terminal, 2h ago');
});

it('says nothing in a session that was started here', () => {
  expect(show(undefined, '09:00', '10:00')).toBe('09:00 10:00');
});
