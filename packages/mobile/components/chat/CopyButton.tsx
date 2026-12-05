import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check, Copy } from 'lucide-react-native';
import { Text } from '../ui/text';
import { useToolTheme } from './tools/shared';
import { copyText } from '../../lib/copy';

const CONFIRM_MS = 1500;

interface CopyButtonProps {
  text: string;
  /** 'end' right-aligns it under a user bubble; assistant turns read left. */
  align?: 'start' | 'end';
  label?: string;
  /** 'icon' drops the caption for tight rows like a tool-card header. */
  variant?: 'label' | 'icon';
  testID?: string;
}

/** Inline copy affordance. Owns its own confirm state, so it suppresses the toast. */
export function CopyButton({
  text,
  align = 'start',
  label = 'Copy',
  variant = 'label',
  testID = 'message-copy',
}: CopyButtonProps) {
  const t = useToolTheme();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const handlePress = () => {
    void copyText(text, null);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), CONFIRM_MS);
  };

  return (
    <View style={{ alignItems: align === 'end' ? 'flex-end' : 'flex-start' }}>
      <Pressable
        testID={testID}
        onPress={handlePress}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={label}
        className="flex-row items-center gap-1 py-0.5"
      >
        {copied ? <Check size={13} color={t.green} /> : <Copy size={13} color={t.text3} />}
        {variant === 'label' ? (
          <Text style={{ color: copied ? t.green : t.text3, fontSize: 11.5, fontWeight: '500' }}>
            {copied ? 'Copied' : label}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}
