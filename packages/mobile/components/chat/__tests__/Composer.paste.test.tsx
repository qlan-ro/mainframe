import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import React from 'react';
import { Alert } from 'react-native';
import { editQueuedMessage } from '../../../lib/api';
import { useComposerQuoteStore } from '../../../store/composer-quote';
import type { Composer as ComposerComponent } from '../Composer';

vi.mock('../../../lib/tool-images', () => ({ loadToolImage: vi.fn(), peekToolImage: vi.fn() }));
vi.mock('expo', () => ({ requireOptionalNativeModule: () => ({}) }));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return {
    X: Icon,
    ChevronLeft: Icon,
    ChevronRight: Icon,
    ChevronDown: Icon,
    Check: Icon,
    ArrowUp: Icon,
    Plus: Icon,
    Shield: Icon,
    ClipboardList: Icon,
    Image: Icon,
    Camera: Icon,
    FileText: Icon,
    Quote: Icon,
    Zap: Icon,
    Wrench: Icon,
    Bot: Icon,
    Lock: Icon,
  };
});
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Passthrough = ({ children }: { children?: React.ReactNode }) => children;
  return {
    ...actual,
    Alert: { alert: vi.fn() },
    KeyboardAvoidingView: Passthrough,
    Keyboard: { addListener: () => ({ remove: () => {} }), dismiss: () => {} },
    Image: ({ testID }: { testID?: string }) => React.createElement('img', { 'data-testid': testID }),
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
    StatusBar: { setHidden: () => {} },
  };
});
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: { children?: React.ReactNode }) => children },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: () => ({}),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(),
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
}));
vi.mock('../../../lib/daemon-client', () => ({ daemonClient: {} }));
vi.mock('../../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/api')>()),
  getCommands: vi.fn().mockResolvedValue([]),
  getSkills: vi.fn().mockResolvedValue([]),
  getAgents: vi.fn().mockResolvedValue([]),
  searchFiles: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../lib/auth', () => ({
  getActiveToken: vi.fn().mockResolvedValue(null),
  getActiveBaseUrl: vi.fn().mockResolvedValue('https://daemon.example.com'),
  getAuthToken: vi.fn().mockResolvedValue(null),
  getDaemonUrl: vi.fn().mockResolvedValue(null),
}));

let capturedOnPaste: ((payload: unknown) => void) | undefined;
function MockTextInputWrapper({
  onPaste,
  children,
}: {
  onPaste: (payload: unknown) => void;
  children: React.ReactNode;
}) {
  capturedOnPaste = onPaste;
  return children;
}
vi.mock('expo-paste-input', () => ({ TextInputWrapper: MockTextInputWrapper }));

const BASE64_BY_URI: Record<string, string> = Object.fromEntries(
  Array.from({ length: 6 }, (_, i) => [`file:///tmp/img${i}.png`, `BASE64_${i}`]),
);
vi.mock('expo-file-system', () => ({
  File: class {
    constructor(public uri: string) {}
    async base64() {
      return BASE64_BY_URI[this.uri];
    }
  },
}));

// PasteInputWrapper loads `expo-paste-input` via a runtime `require()`, which bypasses
// `vi.mock`'s import interception, so the shared CJS module cache is stubbed directly instead.

const pasteInputPath = require.resolve('expo-paste-input');

require.cache[pasteInputPath] = {
  id: pasteInputPath,
  filename: pasteInputPath,
  loaded: true,
  exports: { TextInputWrapper: MockTextInputWrapper },
} as NodeJS.Module;

let Composer: typeof ComposerComponent;

beforeAll(async () => {
  ({ Composer } = await import('../Composer'));
});

function urisFor(count: number) {
  return Array.from({ length: count }, (_, i) => `file:///tmp/img${i}.png`);
}

describe('Composer paste handling', () => {
  it('shows a thumbnail for each pasted image', async () => {
    render(<Composer onSend={vi.fn()} chatId="draft" />);

    await act(async () => {
      await capturedOnPaste?.({ type: 'images', uris: urisFor(2) });
    });

    expect(screen.getByTestId('composer-thumbs-item-0')).toBeTruthy();
    expect(screen.getByTestId('composer-thumbs-item-1')).toBeTruthy();
    expect(screen.queryByTestId('composer-thumbs-item-2')).toBeNull();
  });

  it('appends a copied prompt and its image to the current draft', () => {
    const onSend = vi.fn();
    const { rerender } = render(<Composer chatId="chat_1" onSend={onSend} prefillText="Existing draft" />);
    const image = { name: 'photo.png', mediaType: 'image/png', base64: 'YQ==', uri: 'data:image/png;base64,YQ==' };

    rerender(<Composer chatId="chat_1" onSend={onSend} copiedDraft={{ text: 'Queued prompt', images: [image] }} />);

    expect(screen.getByTestId('composer-thumbs-item-0')).toBeTruthy();
    fireEvent.click(screen.getByTestId('composer-send'));
    expect(onSend).toHaveBeenCalledWith('Existing draft\n\nQueued prompt', [image], undefined);
  });

  it('clears submitted text and images when the shared transcript takes ownership', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    vi.mocked(Alert.alert).mockClear();
    render(<Composer chatId="chat_1" shared onSend={onSend} prefillText="Check the rain plan" />);
    await act(async () => {
      await capturedOnPaste?.({ type: 'images', uris: urisFor(1) });
    });

    await act(async () => fireEvent.click(screen.getByTestId('composer-send')));

    expect(onSend).toHaveBeenCalledOnce();
    expect(screen.queryByDisplayValue('Check the rain plan')).toBeNull();
    expect(screen.queryByTestId('composer-thumbs-item-0')).toBeNull();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('keeps a newly pasted image after submitting a queued text edit', async () => {
    const onSend = vi.fn();
    render(<Composer chatId="chat_1" onSend={onSend} isEditing prefillText="updated prompt" />);
    await act(async () => {
      await capturedOnPaste?.({ type: 'images', uris: urisFor(1) });
    });

    fireEvent.click(screen.getByTestId('composer-send'));
    expect(onSend).toHaveBeenCalledWith('updated prompt', [expect.objectContaining({ base64: 'BASE64_0' })], undefined);
    expect(screen.getByTestId('composer-thumbs-item-0')).toBeTruthy();
  });

  it('keeps a refused queued edit and its quote in the composer', async () => {
    const onSend = vi.fn().mockRejectedValueOnce(new Error('Queue row is already sending'));
    render(<Composer chatId="chat_1" onSend={onSend} isEditing prefillText="updated prompt" />);
    await act(async () => useComposerQuoteStore.getState().setQuote('quoted text'));
    await act(async () => fireEvent.click(screen.getByTestId('composer-send')));

    expect(screen.getByDisplayValue('updated prompt')).toBeTruthy();
    expect(useComposerQuoteStore.getState().quote).toBe('quoted text');
    expect(Alert.alert).toHaveBeenCalledWith('Queued edit failed', 'Queue row is already sending');
    useComposerQuoteStore.getState().clearQuote();
  });

  it('preserves the draft when the queued edit returns 409 queued_message_gone', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ code: 'queued_message_gone' }), { status: 409 }));
    vi.stubGlobal('fetch', fetch);
    const onCancelEdit = vi.fn();
    try {
      render(
        <Composer
          chatId="chat_1"
          isEditing
          prefillText="updated prompt"
          onCancelEdit={onCancelEdit}
          onSend={(text) => editQueuedMessage('chat_1', 'message_1', text)}
        />,
      );
      await act(async () => {
        useComposerQuoteStore.getState().setQuote('quoted text');
        await capturedOnPaste?.({ type: 'images', uris: urisFor(1) });
      });
      await act(async () => fireEvent.click(screen.getByTestId('composer-send')));

      expect(fetch).toHaveBeenCalledWith(
        'https://daemon.example.com/api/chats/chat_1/queue/message_1',
        expect.objectContaining({ method: 'PATCH' }),
      );
      expect(screen.getByDisplayValue('updated prompt')).toBeTruthy();
      expect(useComposerQuoteStore.getState().quote).toBe('quoted text');
      expect(screen.getByTestId('composer-thumbs-item-0')).toBeTruthy();
      expect(onCancelEdit).toHaveBeenCalledOnce();
      expect(Alert.alert).toHaveBeenCalledWith('This message was already sent. Your edit is still in the composer.');
    } finally {
      vi.unstubAllGlobals();
      useComposerQuoteStore.getState().clearQuote();
    }
  });

  it('caps pasted thumbnails at 5 even when more images are pasted', async () => {
    render(<Composer onSend={vi.fn()} chatId="draft" />);

    await act(async () => {
      await capturedOnPaste?.({ type: 'images', uris: urisFor(6) });
    });

    for (let i = 0; i < 5; i++) {
      expect(screen.getByTestId(`composer-thumbs-item-${i}`)).toBeTruthy();
    }
    expect(screen.queryByTestId('composer-thumbs-item-5')).toBeNull();
  });
});
