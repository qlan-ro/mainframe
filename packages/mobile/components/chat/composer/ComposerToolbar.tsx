import type { ReactNode } from 'react';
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
export function ComposerToolbar(props: ComposerToolbarProps) {
  const { touch = false, contextPercent, onSteer, isWorking, hasContent, isEditing, sendDisabled } = props;

  const contextUsage =
    contextPercent !== undefined ? (
      <Text
        accessibilityRole="text"
        accessibilityLabel={`Context used: ${Math.round(contextPercent)} percent`}
        className="text-xs text-mv-text"
      >
        {Math.round(contextPercent)}%
      </Text>
    ) : null;
  const steer = onSteer && isWorking && hasContent && !isEditing && (
    <Pressable
      accessibilityRole="button"
      onPress={onSteer}
      disabled={sendDisabled}
      className="min-h-11 justify-center px-2"
    >
      <Text className="text-mv-text">Steer</Text>
    </Pressable>
  );

  return (
    <View>
      {touch && steer ? <View className="items-end px-2">{steer}</View> : null}
      <View
        className="flex-row items-center"
        style={{
          gap: touch ? 4 : 7,
          paddingHorizontal: touch ? 6 : 10,
          paddingVertical: touch ? 4 : 8,
        }}
      >
        <ToolbarControls {...props} />

        {!touch && contextUsage}
        {!touch && steer}
        <PrimaryActions {...props}>{touch && contextUsage}</PrimaryActions>
      </View>
    </View>
  );
}

function ToolbarControls({
  config,
  touch,
  onAttach,
  onOpenSheet,
}: Pick<ComposerToolbarProps, 'config' | 'touch' | 'onAttach' | 'onOpenSheet'>) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <>
      <Pressable
        testID="composer-attach"
        accessibilityRole="button"
        accessibilityLabel="Add attachment"
        onPress={onAttach}
        hitSlop={touch ? 0 : 7}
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

      {touch ? (
        <View className="flex-1 flex-row items-center" style={{ minWidth: 0, gap: 4 }}>
          <ConfigChips config={config} touch={touch} onOpenSheet={onOpenSheet} />
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="flex-1"
          contentContainerStyle={{ alignItems: 'center', gap: 7 }}
          keyboardShouldPersistTaps="handled"
        >
          <ConfigChips config={config} touch={touch} onOpenSheet={onOpenSheet} />
        </ScrollView>
      )}
    </>
  );
}

function PrimaryActions({ children, ...props }: ComposerToolbarProps & { children: ReactNode }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      testID="composer-primary-actions"
      className="flex-row items-center"
      style={
        children
          ? {
              flexShrink: 0,
              gap: 5,
              paddingStart: 7,
              borderRadius: 16,
              backgroundColor: t.chipBg,
            }
          : undefined
      }
    >
      {children}
      <PrimaryAction {...props} />
    </View>
  );
}

function ConfigChips({ config, touch, onOpenSheet }: Pick<ComposerToolbarProps, 'config' | 'touch' | 'onOpenSheet'>) {
  return (
    <>
      <ComposerChip
        touch={touch}
        shrink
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
        hideLabel={touch && config.planSupported}
        label={config.effectivePermissionLabel ?? (touch ? config.perm?.label : undefined)}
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
    </>
  );
}

function PrimaryAction({
  touch,
  hasContent,
  isEditing,
  onSend,
  onSteer,
  sendDisabled,
  isWorking,
  isStopping,
  onStop,
}: ComposerToolbarProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const showStop = isWorking && !hasContent && !isEditing;
  const size = touch ? 44 : 32;
  const style = { width: size, height: size, borderRadius: 16, flexShrink: 0 };
  return showStop ? (
    <Pressable
      testID={isStopping ? 'composer-stopping' : 'composer-stop'}
      accessibilityRole="button"
      accessibilityLabel={isStopping ? 'Stopping' : 'Stop'}
      onPress={onStop}
      disabled={isStopping}
      className="items-center justify-center"
      style={{
        ...style,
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
      hitSlop={touch ? 0 : 6}
      onPress={onSend}
      disabled={!hasContent || sendDisabled}
      className="items-center justify-center"
      style={{
        ...style,
        backgroundColor: isEditing ? t.green : hasContent ? t.accent : t.chipBg,
      }}
    >
      {isEditing ? <Check size={17} color="white" /> : <ArrowUp size={17} color={hasContent ? 'white' : t.text3} />}
    </Pressable>
  );
}
