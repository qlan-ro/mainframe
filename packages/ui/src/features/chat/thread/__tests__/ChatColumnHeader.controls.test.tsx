import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@/layout/TitleBar', () => ({ ShowSidebar: () => null }));
vi.mock('@/features/session-tabs/SessionTabs', () => ({ SessionTabs: () => null }));
vi.mock('@/features/session-actions/SessionActions', () => ({
  SessionActions: () => <button data-testid="session-actions" />,
}));
vi.mock('@/features/session-panel/SessionPanelToggle', () => ({
  SessionPanelToggle: () => <button data-testid="session-panel-toggle" />,
}));

import { ChatColumnHeader } from '../ChatColumnHeader';

it('keeps Session details as the only trailing tab bar action', () => {
  render(<ChatColumnHeader />);

  const actions = screen.getByTestId('session-actions');
  const panel = screen.getByTestId('session-panel-toggle');
  const header = screen.getByTestId('chat-header');
  expect(header).toContainElement(panel);
  expect(header).not.toContainElement(actions);
  expect(panel).toBe(header.lastElementChild);
});
