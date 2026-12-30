import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { QuitWork } from '@qlan-ro/mainframe-types';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { formatClock } from '@/lib/format-clock';
import { QuitQuestion } from '../QuitQuestion';

const AT = new Date(2026, 11, 31, 6).getTime();
const report = { name: 'Dependency report', at: AT };
const work = (n: number, automation: QuitWork['automation'] = null): QuitWork => ({
  sessions: Array.from({ length: n }, (_, i) => ({ title: `Session ${i + 1}`, project: 'atlas-web' })),
  automation,
});

afterEach(() => {
  cleanup();
  resetHostForTesting();
});

async function ask(asked: QuitWork) {
  const host = new FakeHostBridge();
  vi.spyOn(host.arrivals, 'take').mockResolvedValue(asked as never);
  const quit = { now: vi.spyOn(host.quit, 'now'), closeWindow: vi.spyOn(host.quit, 'closeWindow') };
  setHostForTesting(host);
  render(<QuitQuestion />);
  return { quit, dialog: await screen.findByRole('alertdialog') };
}

it('names five sessions, how many more, and the automation that would not run', async () => {
  const { dialog } = await ask(work(8, report));
  expect(dialog).toHaveAccessibleName('8 sessions are still working');
  expect(dialog).toHaveTextContent(`and “Dependency report” doesn’t run at ${formatClock(AT)}.`);
  expect(dialog).toHaveTextContent('Session 5');
  expect(dialog).not.toHaveTextContent('Session 6');
  expect(dialog).toHaveTextContent('and 3 more');
});

it('asks for an automation alone', async () => {
  const { dialog } = await ask(work(0, report));
  expect(dialog).toHaveAccessibleName(`“Dependency report” runs at ${formatClock(AT)}`);
});

it.each([
  ['{Enter}', 0, 1],
  ['{Escape}', 0, 0],
  ['Quit now', 1, 0],
] as const)('answers %s', async (press, quits, closes) => {
  const { quit } = await ask(work(1));
  if (press === 'Quit now') await userEvent.click(screen.getByRole('button', { name: press }));
  else await userEvent.keyboard(press);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect([quit.now.mock.calls.length, quit.closeWindow.mock.calls.length]).toEqual([quits, closes]);
});
