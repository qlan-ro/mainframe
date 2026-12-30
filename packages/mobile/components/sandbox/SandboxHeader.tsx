import { View, Pressable, Platform } from 'react-native';
import { Text } from '../ui/text';
import { BlurView } from 'expo-blur';
import { useUniwind } from 'uniwind';
import { ChevronLeft, RefreshCw, Maximize2, Play, Square, RotateCcw } from 'lucide-react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MV_DARK, MV_LIGHT, MV_MONO, MV_SHADOWS } from '../../theme/tokens';
import { ChromeBtn } from '../ui/chrome-btn';
import { Spin } from '../ui/spin';

export interface ConfigStatusItem {
  name: string;
  status: string;
}

interface SandboxHeaderProps {
  configName: string;
  isPreview: boolean;
  processStatus: string;
  tunnelUrl: string | null;
  configs: ConfigStatusItem[];
  activeConfigName: string;
  isFullscreen: boolean;
  onSelectConfig: (name: string) => void;
  onRefresh: () => void;
  onToggleFullscreen: () => void;
  onRun: () => void;
  onStop: () => void;
  /** Absent for a server without a config, which could not start again. */
  onRestart?: () => void;
  testID?: string;
}

const STATUS_DOT: Record<string, 'green' | 'amber' | 'text4' | 'red'> = {
  running: 'green',
  starting: 'amber',
  stopped: 'text4',
  failed: 'red',
};

export function SandboxHeader({
  configName,
  isPreview,
  processStatus,
  tunnelUrl,
  configs,
  activeConfigName,
  isFullscreen,
  onSelectConfig,
  onRefresh,
  onToggleFullscreen,
  onRun,
  onStop,
  onRestart,
  testID = 'sandbox-header',
}: SandboxHeaderProps) {
  const insets = useSafeAreaInsets();
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  if (isFullscreen) return null;

  const isRunning = processStatus === 'running' || processStatus === 'starting';

  const chrome = (
    <View
      style={{
        paddingTop: insets.top + 6,
        backgroundColor: t.glass,
        borderBottomWidth: 0.5,
        borderBottomColor: t.border,
      }}
    >
      <View className="min-h-11 flex-row items-center justify-between px-2.5">
        <Pressable
          testID={`${testID}-back`}
          accessibilityRole="button"
          onPress={() => router.back()}
          hitSlop={7}
          className="flex-row items-center gap-0.5 px-1.5 py-1.5"
        >
          <ChevronLeft size={24} strokeWidth={2.5} color={t.accent} />
          <Text style={{ color: t.accent, fontSize: 17, lineHeight: 22 }}>Sessions</Text>
        </Pressable>

        <View className="absolute left-28 right-28 items-center" pointerEvents="none">
          <Text numberOfLines={1} style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>
            {configName}
          </Text>
          {!tunnelUrl ? (
            <View className="mt-0.5 flex-row items-center gap-1.5">
              {processStatus === 'starting' ? (
                <Spin size={9} color={t.amber} />
              ) : (
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: t[STATUS_DOT[processStatus] ?? 'text4'],
                  }}
                />
              )}
              <Text style={{ color: t.text3, fontSize: 12 }}>{processStatus}</Text>
            </View>
          ) : null}
        </View>

        <View className="flex-row items-center gap-2 pr-1">
          {isRunning ? (
            <>
              {onRestart ? (
                <ChromeBtn
                  testID={`${testID}-restart`}
                  label={`Restart ${configName}`}
                  icon={RotateCcw}
                  color={t.text2}
                  onPress={onRestart}
                />
              ) : null}
              <ChromeBtn
                testID={`${testID}-stop`}
                label={`Stop ${configName}`}
                icon={Square}
                color={t.red}
                onPress={onStop}
              />
            </>
          ) : (
            <ChromeBtn
              testID={`${testID}-run`}
              label={`Run ${configName}`}
              icon={Play}
              color={t.green}
              onPress={onRun}
            />
          )}
          {isPreview ? (
            <ChromeBtn
              testID={`${testID}-fullscreen`}
              label="Full screen"
              icon={Maximize2}
              color={t.text2}
              onPress={onToggleFullscreen}
            />
          ) : null}
        </View>
      </View>

      <View className="gap-2 px-4 pb-2.5 pt-1">
        {isPreview && tunnelUrl ? (
          <View className="flex-row items-center gap-2">
            <View className="h-[34px] flex-1 flex-row items-center justify-center gap-1.5 rounded-[10px] bg-mv-chip-bg px-3">
              <Text numberOfLines={1} style={{ fontFamily: MV_MONO, fontSize: 12, color: t.text2 }}>
                {tunnelUrl.replace(/^https?:\/\//, '')}
              </Text>
            </View>
            <ChromeBtn
              testID={`${testID}-refresh`}
              label="Reload preview"
              icon={RefreshCw}
              color={t.text2}
              onPress={onRefresh}
            />
          </View>
        ) : null}

        {configs.length > 1 ? (
          <View className="flex-row rounded-[9px] bg-mv-chip-bg p-0.5">
            {configs.map((c) => {
              const selected = c.name === activeConfigName;
              return (
                <Pressable
                  key={c.name}
                  testID={`${testID}-segment-${c.name}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${c.name}, ${c.status}`}
                  accessibilityState={{ selected }}
                  hitSlop={{ top: 8, bottom: 8 }}
                  onPress={() => onSelectConfig(c.name)}
                  className="min-w-0 flex-1 flex-row items-center justify-center gap-1.5 rounded-[7px] py-[6px]"
                  style={
                    selected
                      ? {
                          backgroundColor: t.content,
                          borderWidth: 0.5,
                          borderColor: t.border,
                          shadowColor: MV_SHADOWS[t.name].shadowColor,
                          shadowOffset: { width: 0, height: 1 },
                          shadowOpacity: 0.1,
                          shadowRadius: 3,
                          elevation: 1,
                        }
                      : undefined
                  }
                >
                  <View
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: t[STATUS_DOT[c.status] ?? 'text4'],
                    }}
                  />
                  <Text
                    numberOfLines={1}
                    style={{
                      flexShrink: 1,
                      fontFamily: MV_MONO,
                      fontSize: 12,
                      fontWeight: '600',
                      color: selected ? t.text : t.text2,
                    }}
                  >
                    {c.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
    </View>
  );

  if (Platform.OS !== 'ios') return chrome;
  return (
    <BlurView
      testID={testID}
      intensity={40}
      tint={colorScheme === 'dark' ? 'dark' : 'light'}
      style={{ overflow: 'hidden' }}
    >
      {chrome}
    </BlurView>
  );
}
