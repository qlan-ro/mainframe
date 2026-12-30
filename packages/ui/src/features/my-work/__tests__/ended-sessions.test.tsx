import { screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useUnreadStore } from '@/store/unread-store';
import { useAutomationNews } from '../../automations/data/use-automation-news';
import { fake, renderHome } from './home-overview-harness';

it('says what came out of each session that ended unopened, failed ones first', () => {
  const ended = (id: string, title: string, custom: object) => ({
    id,
    title,
    status: 'regular',
    custom: { projectId: 'desk', adapterId: 'claude', displayStatus: 'idle', updatedAt: 1, ...custom },
  });
  fake.threads = [
    ended('trim', 'Trim the bundle', { outcome: 'Now 286 kB, charts load later.', updatedAt: 3 }),
    ended('read', 'Rename the tabs', { outcome: 'Renamed all five.' }),
    ended('audit', 'Audit the limits', { failedAt: '2026-12-29T03:00:00Z', failureReason: 'Claude was overloaded' }),
    ended('assistant', 'Home', { outcome: 'This is the chat beside it.' }),
  ];
  useAutomationNews.setState({ news: [] });
  useUnreadStore.setState({ unread: new Set(['trim', 'audit', 'assistant']) });
  renderHome();
  const activity = within(screen.getByTestId('news'));
  expect(activity.getByText('2 sessions not opened yet')).toBeVisible();
  expect(activity.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'Audit the limitsFailed Claude was overloadedFieldnotes',
    'Trim the bundleNow 286 kB, charts load laterFieldnotes',
  ]);
  useUnreadStore.setState({ unread: new Set() });
});
