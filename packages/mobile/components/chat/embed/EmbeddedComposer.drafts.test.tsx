import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ComposerToolbar } from '../composer/ComposerToolbar';
import { useComposerQuoteStore } from '../../../store/composer-quote';
import { Composer } from '../Composer';
import { KeyboardDock } from '../KeyboardDock';
import { EmbeddedComposer } from './EmbeddedComposer';

const { request, rows } = vi.hoisted(() => ({
  request: vi.fn(),
  rows: [
    { messageId: 'queued-1', content: 'Water the ferns' },
    { messageId: 'queued-2', content: 'Repot the basil' },
  ],
}));

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('expo-image-picker', () => ({}));
vi.mock('../composer/pasted-images', () => ({ imagesFromPaste: async () => [] }));
vi.mock('../../../lib/api', () => ({
  ApiRequestError: class ApiRequestError extends Error {
    constructor(
      public status: number,
      public code?: string,
    ) {
      super(`HTTP ${status}`);
    }
  },
}));
vi.mock('../../../store/adapters', () => ({
  useAdaptersStore: (select: (state: { adapters: [] }) => unknown) => select({ adapters: [] }),
}));
vi.mock('../composer/useComposerConfig', () => ({ useComposerConfig: () => ({}) }));
vi.mock('../composer/ComposerSheets', () => ({ ComposerSheets: () => null }));
vi.mock('../composer/PasteInputWrapper', () => ({
  PasteInputWrapper: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../AttachmentSheet', () => ({ AttachmentSheet: () => null }));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../composer/ComposerToolbar', () => ({
  ComposerToolbar: ({ onSend, isEditing }: ComponentProps<typeof ComposerToolbar>) => (
    <button type="button" onClick={onSend}>
      {isEditing ? 'Save edit' : 'Send'}
    </button>
  ),
}));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    request,
    failure: null,
    state: { chatId: 'garden', canSend: true, queueRows: rows, queuedCount: rows.length, running: true },
  }),
}));

beforeEach(() => {
  request.mockReset().mockResolvedValue(true);
  useComposerQuoteStore.setState({ quote: null });
});

const draftField = () => screen.getByTestId('composer-input');
const avoiding = (container: HTMLElement) => container.querySelectorAll('[data-keyboard-avoiding="padding"]');

it.each([
  { name: 'inside the chat dock', ui: () => <KeyboardDock>{<EmbeddedComposer chatId="garden" />}</KeyboardDock> },
  { name: 'on its own', ui: () => <Composer chatId="garden" onSend={() => {}} /> },
])('lifts the composer above the keyboard exactly once $name', ({ ui }) => {
  const { container } = render(ui());
  expect(avoiding(container)).toHaveLength(1);
  expect(avoiding(container)[0]).toContainElement(draftField());
});
