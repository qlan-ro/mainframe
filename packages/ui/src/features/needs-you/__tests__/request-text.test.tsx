import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { fake, renderHome } from '../../my-work/__tests__/home-overview-harness';

const waiting = (id: string, waitingReason: string, waitingText?: string) => ({
  id,
  remoteId: id,
  status: 'regular',
  title: id,
  custom: { projectId: 'desk', hasPending: true, waitingReason, waitingText },
});
const row = (id: string) => within(screen.getByTestId('needs-you')).getByTestId(`needs-you-session-${id}`);

it('says in one line what each session asks', async () => {
  fake.threads = [
    waiting('command', 'permission', 'pnpm test ledger'),
    waiting('file', 'permission', 'Edit src/refunds.ts'),
    waiting('question', 'question', 'Which version do these notes cover?'),
    waiting('plan', 'plan'),
    waiting('tool', 'permission'),
  ];
  renderHome();
  await waitFor(() => expect(row('command')).toHaveTextContent('Wants to run pnpm test ledger'));
  expect(row('file')).toHaveTextContent('Wants to edit src/refunds.ts');
  expect(row('question')).toHaveTextContent('Asks: Which version do these notes cover?');
  expect(row('plan')).toHaveTextContent('Plan ready to review');
  expect(row('tool')).toHaveTextContent('Permission');
});

it('shows a long command in full on hover or focus, with its lines and its hidden characters spelled out', async () => {
  const user = userEvent.setup();
  const command = `for region in eu us; do\n  deploy \u202e --region $region ${'--check '.repeat(40)}\ndone && notify`;
  fake.threads = [waiting('deploy', 'permission', command)];
  renderHome();
  const label = await within(row('deploy')).findByText(/^Wants to run for region/);
  expect(label).toHaveTextContent(/…$/);
  expect(label.textContent).not.toContain('\n');
  await user.hover(label);
  const tooltip = await screen.findByRole('tooltip');
  expect(tooltip.textContent).toContain('do\n  deploy ⟨U+202E⟩ --region');
  expect(tooltip.textContent).toContain('\ndone && notify');
});
