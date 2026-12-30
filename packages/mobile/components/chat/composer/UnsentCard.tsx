import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { CircleAlert } from 'lucide-react-native';
import { unsentMessage, unsentWord, type UnsentMessage } from '../../../lib/unsent-message';
import { updateDraft, useComposerDrafts } from '../../../store/composer-drafts';
import { EMPTY } from '../../../store/send-copies';
import { hexAlpha } from '../../../theme/tokens';
import { Text } from '../../ui/text';
import { useTrayTheme } from '../activity/ComposerTray';

/** The message that is back in this composer unsent, until the person writes on in it. */
export function useUnsentCard(draftKey: string, isEditing: boolean, setText: (text: string) => void) {
  const sentKey = useComposerDrafts((s) => s.sentAs[draftKey]?.key);
  const state = useComposerDrafts();
  const [opened, setOpened] = useState<string>();
  const shown = !isEditing && sentKey !== undefined && sentKey !== opened;
  const unsent = shown ? unsentMessage(state, draftKey) : undefined;
  const open = () => setOpened(sentKey);
  /** What is written while the card still holds the message goes on from it. */
  const write = (text: string) => {
    open();
    setText(unsent ? [unsent.text, text].filter(Boolean).join('\n\n') : text);
  };
  return { unsent, open, write };
}

interface Props {
  draftKey: string;
  message: UnsentMessage;
  sendDisabled?: boolean;
  onSend: () => void;
  onEdit: () => void;
}

const pictures = (count: number) => (count === 1 ? '1 picture' : `${count} pictures`);

export function UnsentCard({ draftKey, message, sendDisabled, onSend, onEdit }: Props) {
  const t = useTrayTheme();
  const actions = [
    { label: 'Send now', color: sendDisabled ? t.text4 : t.accentInk, disabled: sendDisabled, press: onSend },
    { label: 'Edit', color: t.text2, press: onEdit },
    { label: 'Remove', color: t.text2, press: () => updateDraft(draftKey, () => EMPTY) },
  ];
  return (
    <View
      testID="composer-unsent"
      className="m-2 flex-row gap-3 rounded-xl px-3 pt-2.5"
      style={{ borderWidth: 1, borderColor: hexAlpha(t.fail, 0.35), backgroundColor: hexAlpha(t.fail, 0.06) }}
    >
      <CircleAlert size={18} color={t.fail} style={{ marginTop: 2 }} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={4} className="text-mv-16 text-mv-text">
          {message.text || pictures(message.pictures)}
        </Text>
        <Text accessibilityLiveRegion="polite" className="text-mv-14" style={{ color: t.fail }}>
          {[unsentWord(message), message.text && message.pictures && pictures(message.pictures)]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <View className="flex-row gap-6">
          {actions.map(({ label, color, disabled, press }) => (
            <Pressable
              key={label}
              testID={`composer-unsent-${label}`}
              accessibilityRole="button"
              accessibilityState={{ disabled: Boolean(disabled) }}
              disabled={disabled}
              onPress={press}
              className="min-h-11 justify-center"
            >
              <Text className="text-mv-15 font-semibold" style={{ color }}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}
