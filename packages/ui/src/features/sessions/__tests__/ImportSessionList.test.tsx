/** What the import dialog's list hands to the daemon. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { VirtuosoMockContext } from 'react-virtuoso';
import { expect, it, vi } from 'vitest';
import type { ExternalSession } from '@qlan-ro/mainframe-types';

const { getExternalSessions, importExternalSession } = vi.hoisted(() => ({
  getExternalSessions: vi.fn(),
  importExternalSession: vi.fn(async () => ({ id: 'chat-1' })),
}));
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threads: { reload: vi.fn() } }) }));
vi.mock('@/lib/api/external-sessions', () => ({ getExternalSessions, importExternalSession }));

import { TooltipProvider } from '@/components/ui/tooltip';
import { ImportSessionList } from '../ImportSessionList';

const RENAMED: ExternalSession = {
  sessionId: 's1',
  adapterId: 'claude',
  projectPath: '/p',
  firstPrompt: 'Read budget.csv',
  title: 'Budget review',
  name: 'Budget review',
  createdAt: '2026-01-01T00:00:00.000Z',
  modifiedAt: '2026-01-02T00:00:00.000Z',
};

it('imports a renamed session under the name the list shows', async () => {
  getExternalSessions.mockResolvedValue({ sessions: [RENAMED], total: 1, nextOffset: null });
  const onDone = vi.fn();
  render(
    <VirtuosoMockContext.Provider value={{ viewportHeight: 300, itemHeight: 50 }}>
      <TooltipProvider>
        <ImportSessionList port={1} projectId="p1" projectPath="/p" onDone={onDone} />
      </TooltipProvider>
    </VirtuosoMockContext.Provider>,
  );
  expect(await screen.findByText('Budget review')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('import-session-btn'));
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(importExternalSession).toHaveBeenCalledExactlyOnceWith(
    1,
    'p1',
    expect.objectContaining({ sessionId: 's1', name: 'Budget review' }),
  );
});
