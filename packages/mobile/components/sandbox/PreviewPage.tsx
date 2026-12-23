import { useState, useRef, useCallback, useEffect } from 'react';
import type { MutableRefObject, ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { WebView } from 'react-native-webview';
import type { WebViewErrorEvent, WebViewHttpErrorEvent } from 'react-native-webview/lib/WebViewTypes';
import { WifiOff, Play } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { useSandboxStore } from '../../store/sandbox';
import { MV_DARK, MV_LIGHT, MV_MONO, MV_SHADOWS, hexAlpha } from '../../theme/tokens';
import { Spin } from '../ui/spin';
import { Btn } from '../ui/btn';

interface PreviewPageProps {
  projectId: string;
  configName: string;
  refreshRef?: MutableRefObject<(() => void) | null>;
  isFullscreen?: boolean;
}

/** A non-http(s) tunnel url (relative, `data:`, malformed) would crash WKWebView's file-URL loader — never mount the WebView for one. */
function isLiveTunnelUrl(url: string): boolean {
  return /^https?:\/\//.test(url);
}

function FrameLabel({ configName, testID }: { configName: string; testID: string }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      testID={testID}
      className="h-7 items-center justify-center border-b-hairline border-mv-border"
      style={{ backgroundColor: t.content2 }}
    >
      <Text style={{ fontFamily: MV_MONO, fontSize: 11, color: t.text3 }}>{configName}</Text>
    </View>
  );
}

function EmptyState({
  icon: Icon,
  iconColor,
  ringWell,
  title,
  subtitle,
  testID,
  children,
}: {
  icon: typeof Play;
  iconColor: string;
  ringWell?: boolean;
  title: string;
  subtitle?: string;
  testID: string;
  children?: ReactNode;
}) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      testID={testID}
      className="flex-1 items-center justify-center gap-1 px-8"
      style={{ backgroundColor: t.content }}
    >
      <View
        className="mb-4 h-14 w-14 items-center justify-center rounded-2xl"
        style={
          ringWell
            ? {
                backgroundColor: t.content,
                borderWidth: 0.5,
                borderColor: t.border,
                shadowColor: MV_SHADOWS[t.name].shadowColor,
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.08,
                shadowRadius: 10,
                elevation: 3,
              }
            : { backgroundColor: hexAlpha(iconColor, 0.12) }
        }
      >
        <Icon color={iconColor} size={24} />
      </View>
      <Text style={{ color: t.text, fontSize: 17, fontWeight: '600', marginBottom: subtitle ? 6 : 0 }}>{title}</Text>
      {subtitle ? (
        <Text style={{ color: t.text2, fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 260 }}>
          {subtitle}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

export function PreviewPage({ projectId, configName, refreshRef, isFullscreen }: PreviewPageProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const webViewRef = useRef<WebView>(null);
  const [webViewKey, setWebViewKey] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tunnelUrl = useSandboxStore((s) => s.tunnelUrls.get(`${projectId}:${configName}`) ?? null);
  const tunnelError = useSandboxStore((s) => s.tunnelErrors.get(`${projectId}:${configName}`));
  const processStatus = useSandboxStore((s) => s.processStatuses.get(`${projectId}:${configName}`) ?? 'stopped');

  const isRunning = processStatus === 'running' || processStatus === 'starting';

  const handleRefresh = useCallback(() => {
    setRetrying(false);
    setWebViewKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (refreshRef) refreshRef.current = handleRefresh;
    return () => {
      if (refreshRef) refreshRef.current = null;
    };
  }, [handleRefresh, refreshRef]);

  useEffect(() => {
    setRetrying(false);
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [tunnelUrl]);

  const scheduleRetry = useCallback(() => {
    setRetrying(true);
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = setTimeout(() => {
      setRetrying(false);
      setWebViewKey((k) => k + 1);
    }, 4000);
  }, []);

  const handleRetryNow = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    setRetrying(false);
    setWebViewKey((k) => k + 1);
  }, []);

  let body: ReactNode;

  if (tunnelUrl && isLiveTunnelUrl(tunnelUrl)) {
    body = (
      <WebView<object>
        key={webViewKey}
        ref={webViewRef}
        source={{ uri: tunnelUrl }}
        style={{ flex: 1, backgroundColor: t.content }}
        onHttpError={(syntheticEvent: WebViewHttpErrorEvent) => {
          const { statusCode } = syntheticEvent.nativeEvent;
          if (statusCode >= 500) scheduleRetry();
        }}
        onError={(_syntheticEvent: WebViewErrorEvent) => scheduleRetry()}
        renderError={() => (
          <EmptyState
            testID="preview-page-tunnel-error"
            icon={WifiOff}
            iconColor={t.amber}
            ringWell
            title="Preview tunnel unavailable"
            subtitle="The preview can’t be reached now. It loads as soon as the server answers."
          >
            <View className="mb-3 mt-3 h-[34px] flex-row items-center justify-center rounded-[10px] bg-mv-chip-bg px-3">
              <Text numberOfLines={1} style={{ fontFamily: MV_MONO, fontSize: 12, color: t.text2 }}>
                {tunnelUrl.replace(/^https?:\/\//, '')}
              </Text>
            </View>
            {retrying ? (
              <View className="mb-5 flex-row items-center gap-1.5">
                <Spin size={12} color={t.text3} />
                <Text style={{ color: t.text3, fontSize: 13 }}>Retrying automatically</Text>
              </View>
            ) : null}
            <Btn testID="preview-page-retry" kind="tinted" small onPress={handleRetryNow}>
              Retry now
            </Btn>
          </EmptyState>
        )}
        javaScriptEnabled
        domStorageEnabled
        startInLoadingState
        allowsBackForwardNavigationGestures
      />
    );
  } else if (isRunning && tunnelError) {
    body = (
      <EmptyState
        testID="preview-page-tunnel-failed"
        icon={WifiOff}
        iconColor={t.amber}
        title="Preview tunnel unavailable"
        subtitle={tunnelError}
      />
    );
  } else if (isRunning) {
    body = (
      <EmptyState testID="preview-page-starting" icon={Play} iconColor={t.amber} title="Starting server…">
        <View className="mt-3 flex-row items-center gap-1.5">
          <Spin size={12} color={t.text3} />
          <Text style={{ color: t.text3, fontSize: 13 }}>Waiting for tunnel URL</Text>
        </View>
      </EmptyState>
    );
  } else {
    const failed = processStatus === 'failed';
    body = (
      <EmptyState
        testID="preview-page-stopped"
        icon={Play}
        iconColor={failed ? t.red : t.text3}
        title={failed ? 'Failed to start' : 'Not running'}
        subtitle="Start the server to preview it here"
      />
    );
  }

  if (isFullscreen) {
    return (
      <View testID="preview-page-fullscreen" style={{ flex: 1, backgroundColor: t.content }}>
        {body}
      </View>
    );
  }

  return (
    <View testID="preview-page" style={{ flex: 1, backgroundColor: t.windowBg }}>
      <View
        className="flex-1 overflow-hidden rounded-r13 border-hairline border-mv-border"
        style={{
          margin: 10,
          backgroundColor: t.content,
          shadowColor: MV_SHADOWS[t.name].shadowColor,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.06,
          shadowRadius: 20,
          elevation: 3,
        }}
      >
        <FrameLabel testID="preview-page-frame-label" configName={configName} />
        <View style={{ flex: 1 }}>{body}</View>
      </View>
    </View>
  );
}
