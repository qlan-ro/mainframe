import { useCallback, useMemo } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/text';
import { BottomSheetFlatList } from '@gorhom/bottom-sheet';
import { Play, Square, RotateCcw } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { useSandboxStore, filterByProject } from '../../store/sandbox';
import { MV_DARK, MV_LIGHT, MV_MONO } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Divider } from '../ui/group';

interface LaunchConfigRow {
  name: string;
  command: string;
}

interface LaunchConfigSheetProps {
  projectId: string;
  configs: LaunchConfigRow[];
  visible: boolean;
  onClose: () => void;
  onRun: (name: string) => void;
  onStop: (name: string) => void;
  onRestart: (name: string) => void;
}

function ChromeBtn({
  icon: Icon,
  color,
  disabled,
  onPress,
  testID,
}: {
  icon: typeof Play;
  color: string;
  disabled?: boolean;
  onPress?: () => void;
  testID: string;
}) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      hitSlop={7}
      style={{
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: t.chipBg,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Icon color={color} size={15} />
    </Pressable>
  );
}

export function LaunchConfigSheet({
  projectId,
  configs,
  visible,
  onClose,
  onRun,
  onStop,
  onRestart,
}: LaunchConfigSheetProps) {
  const allStatuses = useSandboxStore((s) => s.processStatuses);
  const processStatuses = useMemo(() => filterByProject(allStatuses, projectId), [allStatuses, projectId]);
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  const renderItem = useCallback(
    ({ item }: { item: LaunchConfigRow }) => {
      const status = processStatuses.get(item.name) ?? 'stopped';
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
                <ChromeBtn
                  testID={`launch-config-restart-${item.name}`}
                  icon={RotateCcw}
                  color={t.text2}
                  disabled={status === 'starting'}
                  onPress={() => onRestart(item.name)}
                />
                <ChromeBtn
                  testID={`launch-config-stop-${item.name}`}
                  icon={Square}
                  color={t.red}
                  onPress={() => onStop(item.name)}
                />
              </>
            ) : (
              <ChromeBtn
                testID={`launch-config-run-${item.name}`}
                icon={Play}
                color={isFailed ? t.red : t.green}
                onPress={() => onRun(item.name)}
              />
            )}
          </View>
        </View>
      );
    },
    [processStatuses, onRun, onStop, onRestart, t],
  );

  return (
    <Sheet visible={visible} onClose={onClose} fixedHeight={352} testID="launch-config-sheet">
      <SheetTitle title="Launch configs" onClose={onClose} testID="launch-config-sheet-title" />

      <View className="mx-5 flex-1 overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content">
        <BottomSheetFlatList<LaunchConfigRow>
          testID="launch-config-sheet-list"
          data={configs}
          keyExtractor={(item) => item.name}
          renderItem={renderItem}
          ItemSeparatorComponent={Divider}
          ListEmptyComponent={
            <View className="items-center justify-center px-4 py-8">
              <Text className="text-center text-mv-15 text-mv-text-3">
                No launch configs found.{'\n'}Add a launch.json to your project.
              </Text>
            </View>
          }
        />
      </View>
    </Sheet>
  );
}
