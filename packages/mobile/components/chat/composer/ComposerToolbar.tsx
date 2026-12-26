import type { ReactNode } from 'react';
import Svg, { Circle } from 'react-native-svg';
import { Text } from '../../ui/text';
import { View, Pressable } from 'react-native';
import { ArrowUp, Square } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../../theme/tokens';
import { AttachButton } from './AttachButton';
import { EditingBanner } from './EditingBanner';
import { ComposerChip } from './ComposerChip';
import { Spin } from '../../ui/spin';
import type { ComposerConfig } from './useComposerConfig';
import type { ComposerSheetView } from './ComposerSheets';

interface ComposerToolbarProps {
  config: ComposerConfig;
  touch?: boolean;
  compact?: boolean;
  onCancel?: () => void;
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
  /** Starts voice, beside Send. */
  voiceButton?: ReactNode;
}

export function ComposerToolbar(props: ComposerToolbarProps) {
  const { contextPercent, isWorking, hasContent, isEditing, sendDisabled, isSending } = props;

  if (isEditing)
    return (
      <EditingBanner
        onSave={props.onSend}
        onCancel={props.onCancel}
        disabled={!hasContent || sendDisabled || isSending}
      />
    );
  if (props.compact)
    return (
      <View className="flex-row items-center">
        <ComposerChip config={props.config} compact onPress={() => props.onOpenSheet('model')} />
        {contextPercent !== undefined && contextPercent >= 80 && <ContextGauge percent={contextPercent} />}
        {props.voiceButton}
        {isWorking && <StopAction touch isStopping={props.isStopping} onStop={props.onStop} />}
      </View>
    );
  return <ExpandedToolbar {...props} />;
}

function ExpandedToolbar(props: ComposerToolbarProps) {
  const { touch = false, contextPercent, onSteer, isWorking, hasContent, sendDisabled, isSending } = props;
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
  const steer = onSteer && isWorking && hasContent && !isSending && (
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
      <AttachButton touch={touch} onAttach={props.onAttach} />
      <View className="flex-1 flex-row items-center">
        <ComposerChip config={props.config} onPress={() => props.onOpenSheet('model')} />
      </View>
      {steer}
      {touch && contextPercent !== undefined ? <ContextGauge percent={contextPercent} /> : contextUsage}
      {!steer && props.voiceButton}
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

function PrimaryAction({
  touch,
  hasContent,
  onSend,
  sendDisabled,
  isWorking,
  isStopping,
  onStop,
  isSending,
}: ComposerToolbarProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const showStop = isWorking && (!hasContent || isSending);
  const size = touch ? 44 : 32;
  const style = { width: size, height: size, borderRadius: 16, flexShrink: 0 };
  const disabled = !hasContent || sendDisabled || isSending;
  const glyphColor = disabled ? t.text4 : t.accent;
  if (showStop) return <StopAction touch={touch} isStopping={isStopping} onStop={onStop} />;
  return (
    <Pressable
      testID="composer-send"
      accessibilityRole="button"
      accessibilityLabel={isWorking ? 'Queue message' : 'Send message'}
      hitSlop={touch ? 0 : 6}
      onPress={onSend}
      disabled={disabled}
      className="items-center justify-center"
      style={{
        ...style,
        backgroundColor: touch ? undefined : hasContent ? t.accent : t.chipBg,
      }}
    >
      <ArrowUp size={touch ? 22 : 17} color={touch ? glyphColor : hasContent ? t.onAccent : t.text3} />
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
