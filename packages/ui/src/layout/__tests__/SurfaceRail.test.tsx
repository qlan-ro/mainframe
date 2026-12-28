import { act, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Listing } from '@/features/projects/bot-listings';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useDirectory } from '@/features/projects/bot-listings';
import { useLayoutStore } from '@/store/layout';
import { useUiPrefs } from '@/store/ui-prefs';
import { useViewTabs } from '@/store/view-tabs';
import { SurfaceRail } from '../SurfaceRail';

it('lights the chat button for a conversation, and offers to hide the page while the Overview covers it', () => {
  const data = { bots: [{ id: 'b', coordinator: true, chatId: 'c1' }] } as Listing['data'];
  useUiPrefs.setState({ sidebarView: 'chats' });
  useDirectory.setState({ entries: new Map([['p', { data } as Listing]]) });
  useLayoutStore.getState().setActiveSession('c1');
  render(<SurfaceRail id="chat" />, { wrapper: TooltipProvider });
  expect(screen.getByRole('button', { name: 'Hide chat' })).toHaveAttribute('aria-pressed', 'true');
  act(() => useViewTabs.setState({ tabs: { p: 'overview' } }));
  expect(screen.getByRole('button', { name: 'Hide page' })).toHaveAttribute('aria-pressed', 'false');
});
