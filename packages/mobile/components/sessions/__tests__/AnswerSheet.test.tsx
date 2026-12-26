import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AnswerSheet } from '../AnswerSheet';

const host = { activate: vi.fn() };
let focused = true;
vi.mock('expo-router', () => ({ useIsFocused: () => focused }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('react-native-teleport', () => ({ PortalHost: () => null }));
vi.mock('../../chat/embed/TranscriptHost', () => ({ useTranscriptHost: () => host }));

function Inbox({ waiting }: { waiting: string[] }) {
  const [id, select] = useState<string | null>('A');
  const rows = waiting.map((title) => ({ id: title, title, time: 'now', answerable: title !== 'Plan' }));
  return id && <AnswerSheet id={id} rows={rows} select={select} open={vi.fn()} />;
}

it('advances through short requests and closes when only a plan remains', () => {
  const view = render(<Inbox waiting={['A', 'Plan', 'B']} />);
  expect(screen.getByText('1 of 2 waiting')).toBeVisible();
  view.rerender(<Inbox waiting={['Plan', 'B']} />);
  expect(screen.getByText('B')).toBeVisible();
  view.rerender(<Inbox waiting={['Plan']} />);
  expect(screen.queryByText('Open session')).toBeNull();
});

it('dismisses the sheet when a link takes focus and keeps it closed on return', () => {
  const view = render(<Inbox waiting={['A']} />);
  expect(screen.getByText('Open session')).toBeVisible();
  focused = false;
  view.rerender(<Inbox waiting={['A']} />);
  focused = true;
  view.rerender(<Inbox waiting={['A']} />);
  expect(screen.queryByText('Open session')).toBeNull();
});
