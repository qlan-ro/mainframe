import Svg, { Circle } from 'react-native-svg';
import { Text } from '../../ui/text';
import { View, Pressable, ScrollView } from 'react-native';
import { ArrowUp, Check, Plus, Shield, ClipboardCheck, ClipboardList, Square } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../../theme/tokens';
import { ComposerChip } from './ComposerChip';
import { Spin } from '../../ui/spin';
import type { ComposerConfig } from './useComposerConfig';
import type { ComposerSheetView } from './ComposerSheets';
import { VoiceButton } from '../../voice/VoiceButton';
import type { VoiceSubject } from '../../../lib/voice/voice-session';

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
  /** A turn is running: with nothing typed, or a send still pending, the send slot becomes Stop. */
  isWorking?: boolean;
  /** Stop was tapped and the run has not settled yet. */
  isStopping?: boolean;
  onStop?: () => void;
  /** A send is out and unanswered: its draft stays, and only Stop can act on it. */
  isSending?: boolean;
  /** The conversation the voice button starts. */
  voice?: VoiceSubject;
}

/** Bottom row of the composer card: attach button, config chips, send (or Stop) button. */
export function ComposerToolbar(props: ComposerToolbarProps) {
  const { touch = false, contextPercent, onSteer, isWorking, hasContent, isEditing, sendDisabled, isSending } = props;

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
  const steer = onSteer && isWorking && hasContent && !isEditing && !isSending && (
    <Pressable
      accessibilityRole="button"
      testID="composer-steer"
      onPress={onSteer}
      disabled={sendDisabled}
      className="min-h-11 min-w-11 items-center justify-center"
    >
      <Text className="text-mv-text">Steer</Text>
    </Pressable>
  );

  return (
    <View
      className="flex-row items-center"
      style={{ gap: touch ? 2 : 7, paddingHorizontal: touch ? 4 : 10, paddingVertical: touch ? 0 : 8 }}
    >
      <ToolbarControls {...props} compactModel={Boolean(steer)} />
      {steer}
      {touch && contextPercent !== undefined ? <ContextGauge percent={contextPercent} /> : contextUsage}
      {props.voice && !isEditing && !steer && <VoiceButton subject={props.voice} />}
      <View testID="composer-primary-actions">
        <PrimaryAction {...props} />
      </View>
    </View>
  );
}

function ContextGauge({ percent }: { percent: number }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const circumference = 2 * Math.PI * 7;
  const usage = Math.max(0, Math.min(100, percent));
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`Context used: ${Math.round(usage)} percent`}
      style={{ flexShrink: 0, paddingHorizontal: 4 }}
    >
      <Svg width={18} height={18} viewBox="0 0 18 18">
        <Circle cx={9} cy={9} r={7} fill="none" stroke={t.borderH} strokeWidth={2} />
        {usage > 0 && (
          <Circle
            cx={9}
            cy={9}
            r={7}
            fill="none"
            stroke={usage >= 95 ? t.red : usage >= 80 ? t.amber : t.text2}
            strokeWidth={2}
            strokeDasharray={`${(circumference * usage) / 100} ${circumference}`}
            rotation={-90}
            origin="9,9"
          />
        )}
      </Svg>
    </View>
  );
}

function ToolbarControls({
  config,
  touch,
  onAttach,
  onOpenSheet,
  compactModel,
}: Pick<ComposerToolbarProps, 'config' | 'touch' | 'onAttach' | 'onOpenSheet'> & { compactModel: boolean }) {
  const { theme: colorScheme } = useUniwind();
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
          backgroundColor: touch ? undefined : t.chipBg,
          flexShrink: 0,
        }}
      >
        <Plus size={touch ? 22 : 18} color={t.text2} />
      </Pressable>

      {touch ? (
        <View className="flex-1 flex-row items-center" style={{ minWidth: 0, gap: 4 }}>
          <ConfigChips config={config} touch={touch} compactModel={compactModel} onOpenSheet={onOpenSheet} />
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

function ConfigChips({
  config,
  touch,
  onOpenSheet,
  compactModel,
}: Pick<ComposerToolbarProps, 'config' | 'touch' | 'onOpenSheet'> & { compactModel?: boolean }) {
  return (
    <>
      <ComposerChip
        touch={touch}
        shrink
        hideSuffix={compactModel}
        testID="composer-chip-model"
        dot={touch ? undefined : config.providerColor}
        label={config.modelLabel}
        suffix={config.effortLabel}
        onPress={() => onOpenSheet('model')}
      />
      <ComposerChip
        touch={touch}
        testID="composer-chip-permission"
        icon={Shield}
        hideLabel={touch}
        label={config.effectivePermissionLabel ?? (touch ? config.perm?.label : undefined)}
        permissionMismatch={Boolean(config.requestedPermissionLabel)}
        suffix={config.requestedPermissionLabel ? `Requested: ${config.requestedPermissionLabel}` : null}
        onPress={() => onOpenSheet('perm')}
      />
      {config.planSupported ? (
        <ComposerChip
          touch={touch}
          testID="composer-chip-plan"
          icon={touch && config.planMode ? ClipboardCheck : ClipboardList}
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
  sendDisabled,
  isWorking,
  isStopping,
  onStop,
  isSending,
}: ComposerToolbarProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const showStop = isWorking && !isEditing && (!hasContent || isSending);
  const size = touch ? 44 : 32;
  const style = { width: size, height: size, borderRadius: 16, flexShrink: 0 };
  const disabled = !hasContent || sendDisabled || isSending;
  const glyphColor = disabled ? t.text4 : isEditing ? t.green : t.accent;
  if (showStop) return <StopAction touch={touch} isStopping={isStopping} onStop={onStop} />;
  return (
    <Pressable
      testID="composer-send"
      accessibilityRole="button"
      accessibilityLabel={isWorking && !isEditing ? 'Queue message' : 'Send message'}
      hitSlop={touch ? 0 : 6}
      onPress={onSend}
      disabled={disabled}
      className="items-center justify-center"
      style={{
        ...style,
        backgroundColor: touch ? undefined : isEditing ? t.green : hasContent ? t.accent : t.chipBg,
      }}
    >
      {isEditing ? (
        <Check size={touch ? 22 : 17} color={touch ? glyphColor : t.onAccent} />
      ) : (
        <ArrowUp size={touch ? 22 : 17} color={touch ? glyphColor : hasContent ? t.onAccent : t.text3} />
      )}
    </Pressable>
  );
}

function StopAction({ touch, isStopping, onStop }: Pick<ComposerToolbarProps, 'touch' | 'isStopping' | 'onStop'>) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const size = touch ? 44 : 32;
  return (
    <Pressable
      testID={isStopping ? 'composer-stopping' : 'composer-stop'}
      accessibilityRole="button"
      accessibilityLabel={isStopping ? 'Stopping' : 'Stop'}
      onPress={onStop}
      disabled={isStopping}
      className="items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: 16,
        flexShrink: 0,
        backgroundColor: touch ? undefined : hexAlpha(t.red, 0.12),
      }}
    >
      {isStopping ? (
        <Spin size={touch ? 20 : 15} color={t.red} />
      ) : (
        <Square size={touch ? 19 : 13} color={t.red} fill={t.red} />
      )}
    </Pressable>
  );
}
