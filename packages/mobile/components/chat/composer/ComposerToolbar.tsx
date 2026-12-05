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
  hasContent: boolean;
  isEditing: boolean;
  onAttach: () => void;
  onOpenSheet: (view: ComposerSheetView) => void;
  onSend: () => void;
  /** A turn is running: with nothing typed the send slot becomes Stop. */
  isWorking?: boolean;
  /** Stop was tapped and the run has not settled yet. */
  isStopping?: boolean;
  onStop?: () => void;
}

/** Bottom row of the composer card: attach button, config chips, send (or Stop) button. */
export function ComposerToolbar({
  config,
  hasContent,
  isEditing,
  onAttach,
  onOpenSheet,
  onSend,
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
        onPress={onAttach}
        hitSlop={7}
        className="items-center justify-center"
        style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: t.chipBg, flexShrink: 0 }}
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
          testID="composer-chip-model"
          dot={config.providerColor}
          label={config.modelLabel}
          suffix={config.effortLabel ? `· ${config.effortLabel}` : null}
          onPress={() => onOpenSheet('model')}
        />
        <ComposerChip
          testID="composer-chip-permission"
          icon={Shield}
          label={config.effectivePermissionLabel}
          permissionMismatch={Boolean(config.requestedPermissionLabel)}
          suffix={config.requestedPermissionLabel ? `· Requested: ${config.requestedPermissionLabel}` : null}
          onPress={() => onOpenSheet('perm')}
        />
        {config.planSupported ? (
          <ComposerChip
            testID="composer-chip-plan"
            icon={ClipboardList}
            active={config.planMode}
            onPress={config.togglePlan}
          />
        ) : null}
      </ScrollView>

      {showStop ? (
        <Pressable
          testID={isStopping ? 'composer-stopping' : 'composer-stop'}
          accessibilityLabel={isStopping ? 'Stopping' : 'Stop'}
          onPress={onStop}
          disabled={isStopping}
          className="items-center justify-center"
          style={{
            width: 32,
            height: 32,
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
          onPress={onSend}
          disabled={!hasContent}
          className="items-center justify-center"
          style={{
            width: 32,
            height: 32,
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
