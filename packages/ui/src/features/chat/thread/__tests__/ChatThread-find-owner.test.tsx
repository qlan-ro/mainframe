import { createContext, useContext, type ReactNode } from 'react';
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const Focus = createContext('one');
const Scope = createContext('one');
vi.mock('@assistant-ui/react', () => ({
  ThreadPrimitive: { Root: ({ children }: { children: ReactNode }) => <div>{children}</div> },
  useAui: () => ({}),
  useAuiState: (select: (state: unknown) => unknown) =>
    select({ threads: { mainThreadId: useContext(Focus) }, threadListItem: { id: useContext(Scope) } }),
}));
vi.mock('../ChatThreadViewport', () => ({ ChatThreadViewport: () => null }));
vi.mock('../ChatSelectionToolbar', () => ({ ChatSelectionToolbar: () => null }));
vi.mock('../../composer/edit/composer-edit-context', () => ({
  ComposerEditProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/features/skills/use-chat-skills', () => ({
  SkillsProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../../messages/turn/transcript-scope', () => ({
  RootTranscriptScope: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../../find/FindBar', () => ({ FindBar: () => <div data-testid="find-bar">{useContext(Scope)}</div> }));
vi.mock('../../find/DaemonFind', () => ({
  DaemonFind: () => <div data-testid="search-owner">{useContext(Scope)}</div>,
}));
import { ChatThread } from '../ChatThread';

it('leaves workspace and side threads without search ownership, even if they look focused', () => {
  const view = render(
    <Focus.Provider value="two">
      <Scope.Provider value="two">
        <ChatThread />
        <ChatThread variant="side" />
      </Scope.Provider>
    </Focus.Provider>,
  );
  expect(view.queryByTestId('find-bar')).toBeNull();
  expect(view.queryByTestId('search-owner')).toBeNull();
});

it('renders search supplied by the chat column', () => {
  const view = render(<ChatThread header={<div data-testid="column-search" />} />);
  expect(view.getByTestId('column-search')).toBeInTheDocument();
});
