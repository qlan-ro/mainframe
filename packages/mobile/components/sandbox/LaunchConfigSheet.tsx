import type { LaunchConfigRow } from '../../lib/api';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { BottomSheetFlatList } from '@gorhom/bottom-sheet';
import { Play, Square, RotateCcw } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { useSandboxStore, filterByScope } from '../../store/sandbox';
import { MV_DARK, MV_LIGHT, MV_MONO } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../ui/sheet';
import { ChromeBtn } from '../ui/chrome-btn';
import { LaunchListNotice } from './LaunchListNotice';
import { Divider } from '../ui/group';

interface LaunchConfigSheetProps {
  scope: string;
  configs: LaunchConfigRow[];
  /** Whether `configs` is the project's list, or it is still being read or couldn't be. */
  state?: 'loading' | 'ready' | 'failed';
  onReload?: () => void;
  /** What the row that shows or hides the rest says; none when every config is listed. */
  more?: string | null;
  onMore?: () => void;
  visible: boolean;
  onClose: () => void;
  onRun: (name: string) => void;
  onStop: (name: string) => void;
  onRestart: (name: string) => void;
}

type RowActions = Pick<LaunchConfigSheetProps, 'onRun' | 'onStop' | 'onRestart'>;

function LaunchRow({ item, status, onRun, onStop, onRestart }: RowActions & { item: LaunchConfigRow; status: string }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const isRunning = status === 'running' || status === 'starting';
  const isFailed = status === 'failed';
  const dotColor = isFailed ? t.red : status === 'running' ? t.green : status === 'starting' ? t.amber : t.text4;

  return (
    <View className="flex-row items-center gap-3 px-3.5 py-2.5">
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotColor }} />
      <View className="min-w-0 flex-1">
        <Text className="text-mv-15 font-semibold text-mv-text">{item.name}</Text>
        <Text
          numberOfLines={1}
          style={{ fontFamily: MV_MONO, fontSize: 12.5, lineHeight: 16 }}
          className="mt-0.5 text-mv-text-3"
        >
          {item.command}
        </Text>
      </View>

      <View className="flex-row items-center gap-2">
        {isRunning ? (
          <>
            {item.unlisted ? null : (
              <ChromeBtn
                testID={`launch-config-restart-${item.name}`}
                label={`Restart ${item.name}`}
                icon={RotateCcw}
                color={t.text2}
                disabled={status === 'starting'}
                onPress={() => onRestart(item.name)}
              />
            )}
            <ChromeBtn
              testID={`launch-config-stop-${item.name}`}
              label={`Stop ${item.name}`}
              icon={Square}
              color={t.red}
              onPress={() => onStop(item.name)}
            />
          </>
        ) : (
          <ChromeBtn
            testID={`launch-config-run-${item.name}`}
            label={`Run ${item.name}`}
            icon={Play}
            color={isFailed ? t.red : t.green}
            onPress={() => onRun(item.name)}
          />
        )}
      </View>
    </View>
  );
}

function MoreRow({ label, onPress }: { label: string; onPress?: () => void }) {
  return (
    <>
      <Divider />
      <Pressable
        testID="launch-config-more"
        accessibilityRole="button"
        onPress={onPress}
        className="min-h-11 justify-center px-3.5 active:opacity-60"
      >
        <Text className="text-mv-15 text-mv-text-3">{label}</Text>
      </Pressable>
    </>
  );
}

export function LaunchConfigSheet({
  scope,
  configs,
  state = 'ready',
  onReload = () => {},
  more,
  onMore,
  visible,
  onClose,
  onRun,
  onStop,
  onRestart,
}: LaunchConfigSheetProps) {
  const allStatuses = useSandboxStore((s) => s.processStatuses);
  const processStatuses = useMemo(() => filterByScope(allStatuses, scope), [allStatuses, scope]);

  return (
    <Sheet visible={visible} onClose={onClose} fixedHeight={352} testID="launch-config-sheet">
      <SheetTitle title="Launch configs" onClose={onClose} testID="launch-config-sheet-title" />

      <View className="mx-5 flex-1 overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content">
        <BottomSheetFlatList<LaunchConfigRow>
          testID="launch-config-sheet-list"
          data={configs}
          keyExtractor={(item) => item.name}
          renderItem={({ item }) => (
            <LaunchRow
              item={item}
              status={processStatuses.get(item.name) ?? 'stopped'}
              {...{ onRun, onStop, onRestart }}
            />
          )}
          ItemSeparatorComponent={Divider}
          ListFooterComponent={more ? <MoreRow label={more} onPress={onMore} /> : undefined}
          ListEmptyComponent={<LaunchListNotice state={state} onRetry={onReload} />}
        />
      </View>
    </Sheet>
  );
}
