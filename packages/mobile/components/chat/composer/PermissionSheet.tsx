import { View } from 'react-native';
import { Text } from '../../ui/text';
import { SheetRow } from '../../ui/sheet-row';
import { PERM_MODES, permNote } from './config-data';
import type { ComposerConfig } from './useComposerConfig';

interface PermissionSheetBodyProps {
  config: ComposerConfig;
  testID?: string;
}

export function PermissionSheetBody({ config, testID = 'perm-sheet' }: PermissionSheetBodyProps) {
  const modes = PERM_MODES.filter((mode) => mode.id !== 'auto' || config.autoMode || config.permissionMode === 'auto');

  return (
    <View className="mx-4 mb-[22px]">
      <View className="overflow-hidden rounded-r13 border-hairline border-mv-border bg-mv-content">
        {modes.map((m, i) => (
          <SheetRow
            key={m.id}
            testID={`${testID}-mode-${m.id}`}
            first={i === 0}
            title={m.label}
            note={permNote(m, config.resolvedAdapterId)}
            selected={m.id === config.permissionMode}
            onPress={() => config.setPermission(m.id)}
          />
        ))}
      </View>
      <Text className="px-4 pt-[7px] text-mv-13 text-mv-text-3">
        Controls how much the agent can do on its own before pausing for your approval.
      </Text>
    </View>
  );
}
