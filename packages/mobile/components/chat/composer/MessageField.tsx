import type { ComponentProps, Ref } from 'react';
import { TextInput, type TextInputHandle } from '../../ui/text';
import { useTrayTheme } from '../activity/ComposerTray';
import { PasteInputWrapper } from './PasteInputWrapper';

interface Props {
  ref: Ref<TextInputHandle>;
  text: string;
  setText: (text: string) => void;
  placeholder: string;
  shared?: boolean;
  compact: boolean;
  /** One line beside the buttons, which grows. */
  line?: boolean;
  onPaste: ComponentProps<typeof PasteInputWrapper>['onPaste'];
  onFocusChange: (focused: boolean) => void;
}

export function MessageField({
  ref,
  text,
  setText,
  placeholder,
  shared,
  compact,
  line,
  onPaste,
  onFocusChange,
}: Props) {
  const t = useTrayTheme();
  const beside = compact || line;
  return (
    <PasteInputWrapper onPaste={onPaste}>
      <TextInput
        ref={ref}
        testID="composer-input"
        accessibilityLabel="Message"
        keyboardAppearance={t.name}
        style={{
          fontSize: shared ? 17 : 16,
          lineHeight: 22,
          minHeight: beside ? 44 : 22,
          maxHeight: compact && !line ? 44 : shared ? 132 : 110,
          paddingTop: beside ? 11 : shared ? 0 : 3,
          paddingBottom: beside ? 11 : shared ? 0 : 5,
          color: t.text,
          textAlignVertical: 'top',
        }}
        placeholder={placeholder}
        placeholderTextColor={t.text4}
        value={text}
        onChangeText={setText}
        onFocus={() => onFocusChange(true)}
        onBlur={() => onFocusChange(false)}
        editable
        multiline
      />
    </PasteInputWrapper>
  );
}
