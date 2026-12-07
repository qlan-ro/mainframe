import { createContext, useCallback, useContext, useEffect, useRef, useState, lazy, Suspense } from 'react';
import type { ReactNode, RefObject } from 'react';
import { AppState, I18nManager, Platform, View, useWindowDimensions } from 'react-native';
import { useColorScheme } from 'nativewind';
import { useTokenRevisions } from '../../../lib/token-store';
import { useServersStore } from '../../../store/servers';
import { desktopPalette } from '../../../theme/desktop-palette.generated';
import { useTranscriptBridge } from './useTranscriptBridge';
import { useTranscriptDocument } from './useTranscriptDocument';

const TranscriptWebView = lazy(() =>
  import('./TranscriptWebView').then(({ TranscriptWebView }) => ({
    default: TranscriptWebView,
  })),
);

type Target = { chatId: string; activatedAt: number; placeholder: RefObject<View | null> };
type Bounds = { target: Target; left: number; top: number; width: number; height: number };
type Host = {
  activate: (chatId: string, placeholder: Target['placeholder']) => () => void;
  position: () => void;
  state: ReturnType<typeof useTranscriptBridge>['state'];
  failure: ReturnType<typeof useTranscriptBridge>['failure'] | 'assets' | 'document';
  retry: () => void;
  request: ReturnType<typeof useTranscriptBridge>['chatRequest'];
};

const Context = createContext<Host | null>(null);

export function useTranscriptHost() {
  const host = useContext(Context);
  if (!host) throw new Error('Shared transcript host is missing');
  return host;
}

export function TranscriptContainer({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const server = useServersStore((s) => s.servers.find(({ id }) => id === s.activeId));
  const revision = useTokenRevisions((s) => (server ? (s[server.id] ?? 0) : 0));
  const { colorScheme } = useColorScheme();
  const { fontScale } = useWindowDimensions();
  const theme = colorScheme === 'dark' ? 'dark' : 'light';
  const scale = Math.min(2, Math.max(0.75, fontScale));
  return (
    <TranscriptHost
      enabled={enabled}
      connectionKey={JSON.stringify([server?.id, server?.host, revision])}
      theme={theme}
      scale={scale}
    >
      {children}
    </TranscriptHost>
  );
}

function TranscriptHost({
  children,
  theme,
  scale,
  enabled,
  connectionKey,
}: {
  children: ReactNode;
  theme: string;
  scale: number;
  enabled: boolean;
  connectionKey: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState<Target | null>(null);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const root = useRef<View>(null);
  const active = useRef<Target | null>(null);

  const position = useCallback(() => {
    const current = active.current;
    current?.placeholder.current?.measureInWindow((x, y, width, height) => {
      root.current?.measureInWindow((rootX, rootY) => {
        if (active.current === current) setBounds({ target: current, left: x - rootX, top: y - rootY, width, height });
      });
    });
  }, []);

  const activate = useCallback<Host['activate']>(
    (chatId, placeholder) => {
      const current = { chatId, placeholder, activatedAt: Date.now() };
      active.current = current;
      setTarget(current);
      position();
      return () => {
        if (active.current !== current) return;
        active.current = null;
        setTarget(null);
      };
    },
    [position],
  );

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const retry = useCallback(() => {
    void import('../../../lib/transcript-assets').then(({ restartTranscriptServer }) => {
      restartTranscriptServer();
      reload();
    });
  }, [reload]);

  return (
    <View ref={root} collapsable={false} style={{ flex: 1 }} onLayout={position}>
      <TranscriptPage
        {...{ attempt, target, bounds, theme, scale, activate, position, retry, reload, enabled, connectionKey }}
      >
        {children}
      </TranscriptPage>
    </View>
  );
}

type PageProps = Pick<Host, 'activate' | 'position' | 'retry'> & {
  children: ReactNode;
  attempt: number;
  reload: () => void;
  enabled: boolean;
  connectionKey: string;
  target: Target | null;
  bounds: Bounds | null;
  theme: string;
  scale: number;
};

function TranscriptPage({
  children,
  attempt,
  target,
  bounds,
  theme,
  scale,
  activate,
  position,
  retry,
  reload,
  enabled,
  connectionKey,
}: PageProps) {
  const { document, failed } = useTranscriptDocument(attempt, enabled);
  const generation = JSON.stringify([attempt, enabled, connectionKey]);
  const bridge = useTranscriptBridge(document, target?.chatId, theme, scale, generation);
  useEffect(() => {
    if (!bridge.state.chatId) return;
    bridge.web.current?.injectJavaScript(
      `if (location.href === ${JSON.stringify(document)}) {
        document.documentElement.classList.toggle('dark', ${theme === 'dark'});
        document.documentElement.style.fontSize = '${scale * 100}%';
      } true;`,
    );
  }, [bridge.state.chatId, bridge.web, document, generation, theme, scale]);
  const [failedDocument, setFailedDocument] = useState(-1);
  const fail = () => setFailedDocument(attempt);
  const failure = failed ? 'assets' : failedDocument === attempt ? 'document' : bridge.failure;
  const visible = Boolean(target && bounds?.target === target && !failure && bridge.state.chatId === target.chatId);
  const { left = 0, top = 0, width = 1, height = 1 } = bounds ?? {};
  // The native stack can receive edge swipes only outside the root WebView.
  const backGestureInset = Platform.OS === 'ios' && width > 12 ? 12 : 0;
  const frame = {
    left: I18nManager.isRTL ? left : left + backGestureInset,
    top,
    width: width - backGestureInset,
    height,
  };
  const ready = visible && bridge.state.load === 'ready';
  useEffect(() => {
    if (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1' && ready && target) {
      console.info('[shared transcript] chat ready', Date.now() - target.activatedAt);
    }
  }, [ready, target]);

  useEffect(() => {
    if (!document) return;
    let active = true;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (failedDocument === attempt) {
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
  }, [document, retry, failedDocument, attempt]);

  return (
    <Context.Provider value={{ activate, position, state: bridge.state, failure, retry, request: bridge.chatRequest }}>
      {children}
      {document && (
        <View
          pointerEvents={visible ? 'auto' : 'none'}
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
          style={{ position: 'absolute', ...frame, opacity: visible ? 1 : 0 }}
        >
          <Suspense fallback={null}>
            <TranscriptWebView
              key={generation}
              document={document}
              style={{ backgroundColor: desktopPalette[theme === 'dark' ? 'dark' : 'light'].content }}
              ref={bridge.web}
              onMessage={({ nativeEvent }) => bridge.receive(nativeEvent.data)}
              onError={fail}
              onHttpError={fail}
              onContentProcessDidTerminate={reload}
              onRenderProcessGone={reload}
            />
          </Suspense>
        </View>
      )}
    </Context.Provider>
  );
}
