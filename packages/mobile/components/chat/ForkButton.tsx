import { useState } from 'react';
import { Pressable } from 'react-native';
import { GitFork } from 'lucide-react-native';
import { Text } from '../ui/text';
import { useToolTheme } from './tools/shared';

interface ForkButtonProps {
  /** Resolves once the fork finished (or failed); the button is inert meanwhile. */
  onFork: () => Promise<void>;
  testID?: string;
}

/** Inline "Fork from here" affordance beside Copy on a finished assistant turn. */
export function ForkButton({ onFork, testID = 'assistant-message-fork' }: ForkButtonProps) {
  const t = useToolTheme();
  const [busy, setBusy] = useState(false);

  const handlePress = () => {
    if (busy) return;
    setBusy(true);
    onFork().finally(() => setBusy(false));
  };

  return (
    <Pressable
      testID={testID}
      onPress={handlePress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Fork from here"
      className="flex-row items-center gap-1 py-0.5"
      style={{ opacity: busy ? 0.5 : 1 }}
    >
      <GitFork size={13} color={t.text3} />
      <Text style={{ color: t.text3, fontSize: 11.5, fontWeight: '500' }}>Fork</Text>
    </Pressable>
  );
}
