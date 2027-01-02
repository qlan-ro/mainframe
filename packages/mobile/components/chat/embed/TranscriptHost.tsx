import { createContext, useCallback, useContext, useEffect, useState, lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { AppState, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Portal, PortalProvider } from 'react-native-teleport';
import { useUniwind } from 'uniwind';
import { useTokenRevisions } from '../../../lib/token-store';
import { setComposerQuote } from '../../../store/composer-quote';
import { useServersStore } from '../../../store/servers';
import { useSettingsStore } from '../../../store/settings';
import { desktopPalette } from '../../../theme/desktop-palette.generated';
import { useTranscriptBridge, type TranscriptDisplay } from './useTranscriptBridge';
import { useTranscriptDocument } from './useTranscriptDocument';
import { useTranscriptFind } from './useTranscriptFind';
import { useTranscriptPages } from './useTranscriptPages';
import type { UploadsReport } from './picture-send';
import { EMBED_VERSION } from '@qlan-ro/mainframe-client-core/embed/bridge';

const TranscriptWebView = lazy(() =>
  import('./TranscriptWebView').then(({ TranscriptWebView }) => ({
    default: TranscriptWebView,
  })),
);

type Target = { connectionKey: string; chatId: string; bot?: string; activatedAt: number; hostName: string };
type Host = {
  /** `bot`: whose chat it is, which the page shows as questions and answers. */
  activate: (chatId: string, hostName: string, bot?: string) => () => void;
  state: ReturnType<typeof useTranscriptBridge>['state'];
  failure: ReturnType<typeof useTranscriptBridge>['failure'] | 'assets' | 'document';
  retry: () => void;
  request: ReturnType<typeof useTranscriptBridge>['chatRequest'];
  find: Pick<ReturnType<typeof useTranscriptFind>, 'state' | 'command'>;
  /** Says to the page how far a message's pictures are. */
  tellUploads: (report: UploadsReport) => void;
  pages: Pick<ReturnType<typeof useTranscriptPages>, 'state' | 'command'>;
};

const Context = createContext<Host | null>(null);

export function useTranscriptHost() {
  const host = useContext(Context);
  if (!host) throw new Error('Shared transcript host is missing');
  return host;
}

export function TranscriptContainer({ children }: { children: ReactNode }) {
  const server = useServersStore((s) => s.servers.find(({ id }) => id === s.activeId));
  const revision = useTokenRevisions((s) => (server ? (s[server.id] ?? 0) : 0));
  const { theme: colorScheme } = useUniwind();
  const { fontScale } = useWindowDimensions();
  const showRunningSteps = useSettingsStore((s) => s.showRunningSteps);
  const showMentionedFiles = useSettingsStore((s) => s.showMentionedFiles);
  const display: TranscriptDisplay = {
    theme: colorScheme === 'dark' ? 'dark' : 'light',
    fontScale: Math.min(2, Math.max(0.75, fontScale)),
    showRunningSteps,
    showMentionedFiles,
  };
  return (
    <PortalProvider>
      <TranscriptHost connectionKey={JSON.stringify([server?.id, server?.host, revision])} display={display}>
        {children}
      </TranscriptHost>
    </PortalProvider>
  );
}

function TranscriptHost({
  children,
  connectionKey,
  display,
}: {
  children: ReactNode;
  display: TranscriptDisplay;
  connectionKey: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [selection, setTarget] = useState<Target | null>(null);
  const activate = useCallback<Host['activate']>(
    (chatId, hostName, bot) => {
      const current = { connectionKey, chatId, bot, hostName, activatedAt: Date.now() };
      setTarget(current);
      return () => setTarget((active) => (active === current ? null : active));
    },
    [connectionKey],
  );
  const target = selection?.connectionKey === connectionKey ? selection : null;

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const retry = useCallback(() => {
    void import('../../../lib/transcript-assets').then(({ restartTranscriptServer }) => {
      restartTranscriptServer();
      reload();
    });
  }, [reload]);

  return (
    <TranscriptPage {...{ attempt, target, activate, retry, reload, connectionKey, display }}>
      {children}
    </TranscriptPage>
  );
}

type PageProps = Pick<Host, 'activate' | 'retry'> & {
  children: ReactNode;
  attempt: number;
  reload: () => void;
  connectionKey: string;
  target: Target | null;
  display: TranscriptDisplay;
};

function TranscriptPage({ children, attempt, target, display, activate, retry, reload, connectionKey }: PageProps) {
  const { theme, fontScale } = display;
  const { document, failed } = useTranscriptDocument(attempt);
  const generation = JSON.stringify([attempt, connectionKey]);
  const bridge = useTranscriptBridge(document, target?.chatId, display, generation, target?.bot);
  const find = useTranscriptFind(bridge.web, document, generation);
  const pages = useTranscriptPages(bridge.web, document, generation);
  useEffect(() => {
    if (!bridge.state.chatId) return;
    bridge.web.current?.injectJavaScript(
      `if (location.href === ${JSON.stringify(document)}) {
        document.documentElement.classList.toggle('dark', ${theme === 'dark'});
        document.documentElement.style.fontSize = '${fontScale * 100}%';
      } true;`,
    );
  }, [bridge.state.chatId, bridge.web, document, generation, theme, fontScale]);
  const tellUploads = useCallback(
    (report: UploadsReport) => {
      const message = JSON.stringify({ version: EMBED_VERSION, type: 'uploads', ...report });
      bridge.web.current?.injectJavaScript(
        `if (location.href === ${JSON.stringify(document)}) window.mainframeTranscriptReceive?.(${message}); true;`,
      );
    },
    [bridge.web, document],
  );
  const [failedDocument, setFailedDocument] = useState(-1);
  const fail = () => setFailedDocument(attempt);
  const failure = failed ? 'assets' : failedDocument === attempt ? 'document' : bridge.failure;
  const visible = Boolean(target && !failure && bridge.state.chatId === target.chatId);
  const ready = visible && bridge.state.load === 'ready';
  useEffect(() => {
    if (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1' && ready && target) {
      console.info('[shared transcript] chat ready', Date.now() - target.activatedAt);
    }
  }, [ready, target]);

  useAssetRecovery(document, retry, failedDocument === attempt);

  return (
    <Context.Provider
      value={{ activate, state: bridge.state, failure, retry, request: bridge.chatRequest, find, pages, tellUploads }}
    >
      {document && (
        <TranscriptSlot
          {...{ document, target, visible, generation, theme, bridge, fail, reload }}
          onEvent={(event) => {
            find.receive(event);
            pages.receive(event);
          }}
        />
      )}
      {children}
    </Context.Provider>
  );
}

function useAssetRecovery(document: string | null | undefined, retry: () => void, failed: boolean) {
  useEffect(() => {
    if (!document) return;
    let active = true;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (failed) {
        retry();
        return;
      }
      void fetch(document, { cache: 'no-store' }).then(
        (response) => {
          if (!response.ok && active) retry();
        },
        () => {
          if (active) retry();
        },
      );
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [document, retry, failed]);
}

type SlotProps = {
  document: string;
  target: Target | null;
  visible: boolean;
  generation: string;
  theme: string;
  bridge: ReturnType<typeof useTranscriptBridge>;
  fail: () => void;
  reload: () => void;
  onEvent: ReturnType<typeof useTranscriptFind>['receive'];
};

function TranscriptSlot({ document, target, visible, generation, theme, bridge, fail, reload, onEvent }: SlotProps) {
  const { width, height } = useWindowDimensions();
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', width, height, pointerEvents: 'none' }}
    >
      <Portal hostName={target?.hostName} style={StyleSheet.absoluteFill}>
        <View
          pointerEvents={visible ? 'auto' : 'none'}
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
          style={{ flex: 1, opacity: visible ? 1 : 0 }}
        >
          <Suspense fallback={null}>
            <TranscriptWebView
              key={generation}
              document={document}
              onQuote={(text) => target && setComposerQuote(target.chatId, text)}
              style={{ backgroundColor: desktopPalette[theme === 'dark' ? 'dark' : 'light'].content }}
              ref={bridge.web}
              onMessage={({ nativeEvent }) => onEvent(bridge.receive(nativeEvent.data))}
              onError={fail}
              onHttpError={fail}
              onContentProcessDidTerminate={reload}
              onRenderProcessGone={reload}
            />
          </Suspense>
        </View>
      </Portal>
    </View>
  );
}
