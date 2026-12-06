import { Text } from '../../ui/text';
import { View, Pressable, ScrollView } from 'react-native';
import { ArrowUp, Check, Plus, Shield, ClipboardList, Square } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../../theme/tokens';
import { ComposerChip } from './ComposerChip';
import { Spin } from '../../ui/spin';
import type { ComposerConfig } from './useComposerConfig';
import type { ComposerSheetView } from './ComposerSheets';

interface ComposerToolbarProps {
  config: ComposerConfig;
  touch?: boolean;
  hasContent: boolean;
  isEditing: boolean;
  onAttach: () => void;
  onOpenSheet: (view: ComposerSheetView) => void;
  onSend: () => void;
  onSteer?: () => void;
  sendDisabled?: boolean;
  contextPercent?: number;
  /** A turn is running: with nothing typed the send slot becomes Stop. */
  isWorking?: boolean;
  /** Stop was tapped and the run has not settled yet. */
  isStopping?: boolean;
  onStop?: () => void;
}

/** Bottom row of the composer card: attach button, config chips, send (or Stop) button. */
export function ComposerToolbar({
  config,
  touch = false,
  hasContent,
  isEditing,
  onAttach,
  onOpenSheet,
  onSend,
  onSteer,
  sendDisabled,
  contextPercent,
  isWorking = false,
  isStopping = false,
  onStop,
}: ComposerToolbarProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  // Typing during a run keeps Send so the message queues behind it; an empty composer offers Stop.
  const showStop = isWorking && !hasContent && !isEditing;

  return (
    <View className="flex-row items-center" style={{ gap: 7, paddingHorizontal: 10, paddingVertical: 8 }}>
      <Pressable
        testID="composer-attach"
        accessibilityRole="button"
        accessibilityLabel="Add attachment"
        onPress={onAttach}
        hitSlop={7}
        className="items-center justify-center"
        style={{
          width: touch ? 44 : 30,
          height: touch ? 44 : 30,
          borderRadius: 15,
          backgroundColor: t.chipBg,
          flexShrink: 0,
        }}
      >
        <Plus size={18} color={t.text2} />
      </Pressable>

      {/* Scrolls: a long model label plus the effort suffix overflows the row on a small phone. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="flex-1"
        contentContainerStyle={{ alignItems: 'center', gap: 7 }}
        keyboardShouldPersistTaps="handled"
      >
        <ComposerChip
          touch={touch}
          testID="composer-chip-model"
          dot={config.providerColor}
          label={config.modelLabel}
          suffix={config.effortLabel ? `· ${config.effortLabel}` : null}
          onPress={() => onOpenSheet('model')}
        />
        <ComposerChip
          touch={touch}
          testID="composer-chip-permission"
          icon={Shield}
          label={config.effectivePermissionLabel}
          permissionMismatch={Boolean(config.requestedPermissionLabel)}
          suffix={config.requestedPermissionLabel ? `· Requested: ${config.requestedPermissionLabel}` : null}
          onPress={() => onOpenSheet('perm')}
        />
        {config.planSupported ? (
          <ComposerChip
            touch={touch}
            testID="composer-chip-plan"
            icon={ClipboardList}
            active={config.planMode}
            onPress={config.togglePlan}
          />
        ) : null}
      </ScrollView>

      {contextPercent !== undefined && (
        <Text
          accessibilityRole="button"
          accessibilityLabel={`Context used: ${Math.round(contextPercent)} percent`}
          className="text-xs text-mv-text"
        >
          {Math.round(contextPercent)}%
        </Text>
      )}
      {onSteer && isWorking && hasContent && !isEditing && (
        <Pressable
          accessibilityRole="button"
          onPress={onSteer}
          disabled={sendDisabled}
          className="min-h-11 justify-center px-2"
        >
          <Text className="text-mv-text">Steer</Text>
        </Pressable>
      )}
      {showStop ? (
        <Pressable
          testID={isStopping ? 'composer-stopping' : 'composer-stop'}
          accessibilityRole="button"
          accessibilityLabel={isStopping ? 'Stopping' : 'Stop'}
          onPress={onStop}
          disabled={isStopping}
          className="items-center justify-center"
          style={{
            width: touch ? 44 : 32,
            height: touch ? 44 : 32,
            borderRadius: 16,
            flexShrink: 0,
            backgroundColor: hexAlpha(t.red, 0.12),
          }}
        >
          {isStopping ? <Spin size={15} color={t.red} /> : <Square size={13} color={t.red} fill={t.red} />}
        </Pressable>
      ) : (
        <Pressable
          testID="composer-send"
          accessibilityRole="button"
          accessibilityLabel={isWorking && onSteer && !isEditing ? 'Queue message' : 'Send message'}
          hitSlop={6}
          onPress={onSend}
          disabled={!hasContent || sendDisabled}
          className="items-center justify-center"
          style={{
            width: touch ? 44 : 32,
            height: touch ? 44 : 32,
            borderRadius: 16,
            flexShrink: 0,
            backgroundColor: isEditing ? t.green : hasContent ? t.accent : t.chipBg,
          }}
        >
          {isEditing ? <Check size={17} color="white" /> : <ArrowUp size={17} color={hasContent ? 'white' : t.text3} />}
        </Pressable>
      )}
    </View>
  );
}
