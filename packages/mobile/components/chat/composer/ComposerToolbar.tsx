import type { ReactNode } from 'react';
import Svg, { Circle } from 'react-native-svg';
import { Text } from '../../ui/text';
import { View, Pressable } from 'react-native';
import { ArrowUp, Check, Square } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../../theme/tokens';
import { AttachButton } from './AttachButton';
import { ComposerChip } from './ComposerChip';
import { Spin } from '../../ui/spin';
import type { ComposerConfig } from './useComposerConfig';
import type { ComposerSheetView } from './ComposerSheets';
import { useSettled } from '../../../hooks/useFirstTap';

interface ComposerToolbarProps {
  config: ComposerConfig;
  touch?: boolean;
  compact?: boolean;
  /** A bot's one-line box: its model and permissions stand behind its name instead. */
  line?: boolean;
  hasContent: boolean;
  isEditing: boolean;
  onAttach: () => void;
  onOpenSheet: (view: ComposerSheetView) => void;
  onSend: () => void;
  /** Given, Send joins the running turn, and Queue beside it waits for the turn to end. */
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
  const { contextPercent, isWorking } = props;

  if (props.line)
    return (
      <View className="flex-row items-center">
        <QueueAction {...props} />
        {!props.isEditing && props.voiceButton}
        {(props.hasContent || isWorking) && <PrimaryAction {...props} touch />}
      </View>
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

const canSteer = ({ onSteer, isEditing, hasContent, isSending }: ComposerToolbarProps) =>
  Boolean(onSteer && !isEditing && hasContent && !isSending);

function QueueAction(props: ComposerToolbarProps) {
  if (!canSteer(props) || !props.isWorking) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Queue message"
      testID="composer-queue"
      onPress={props.onSend}
      disabled={props.sendDisabled}
      className="min-h-11 min-w-11 items-center justify-center"
    >
      <Text className="text-mv-text">Queue</Text>
    </Pressable>
  );
}

function ExpandedToolbar(props: ComposerToolbarProps) {
  const { touch = false, contextPercent, isEditing } = props;
  const steer = canSteer(props);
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

  return (
    <View
      className="flex-row items-center"
      style={{ gap: touch ? 2 : 7, paddingLeft: isEditing ? 23 : 15, paddingRight: 13, paddingVertical: touch ? 0 : 8 }}
    >
      {!isEditing && <AttachButton touch={touch} onAttach={props.onAttach} />}
      <View className="flex-1 flex-row items-center">
        <ComposerChip config={props.config} onPress={() => props.onOpenSheet('model')} />
      </View>
      <QueueAction {...props} />
      {touch && contextPercent !== undefined ? <ContextGauge percent={contextPercent} /> : contextUsage}
      {!(steer && props.isWorking) && !isEditing && props.voiceButton}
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

function PrimaryAction(props: ComposerToolbarProps) {
  const { touch, hasContent, isEditing, sendDisabled, isWorking, isStopping, onStop, isSending } = props;
  const steer = canSteer(props);
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const Glyph = isEditing ? Check : ArrowUp;
  const showStop = isWorking && !isEditing && (!hasContent || isSending);
  const size = touch ? 44 : 32;
  const style = { width: size, height: size, borderRadius: 16, flexShrink: 0 };
  const disabled = !hasContent || sendDisabled || isSending;
  const glyphColor = disabled ? t.text4 : t.accent;
  if (showStop) return <StopAction touch={touch} isStopping={isStopping} onStop={onStop} />;
  return (
    <Pressable
      testID="composer-send"
      accessibilityRole="button"
      accessibilityLabel={isEditing ? 'Save edit' : isWorking ? (steer ? 'Steer' : 'Queue message') : 'Send message'}
      hitSlop={touch ? 0 : 6}
      onPress={steer ? props.onSteer : props.onSend}
      disabled={disabled}
      className="items-center justify-center"
      style={{
        ...style,
        backgroundColor: touch ? undefined : hasContent ? t.accent : t.chipBg,
      }}
    >
      <Glyph size={touch ? 22 : 17} color={touch ? glyphColor : hasContent ? t.onAccent : t.text3} />
    </Pressable>
  );
}

type StopProps = Pick<ComposerToolbarProps, 'touch' | 'isStopping' | 'onStop'> & { testID?: string };

/** It takes the place of Send, so a double tap there must not reach it. */
export function StopAction({ touch, isStopping, onStop, testID }: StopProps) {
  const settled = useSettled();
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const size = touch ? 44 : 32;
  return (
    <Pressable
      testID={testID ?? (isStopping ? 'composer-stopping' : 'composer-stop')}
      accessibilityRole="button"
      accessibilityLabel={isStopping ? 'Stopping' : 'Stop'}
      onPress={() => settled() && onStop?.()}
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
