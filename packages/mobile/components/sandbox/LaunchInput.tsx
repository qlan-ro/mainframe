import { useEffect, useState } from 'react';
import { Pressable, TextInput } from 'react-native';
import { useUniwind } from 'uniwind';
import { useConnectionState } from '../../hooks/useConnectionState';
import { writeLaunchTerminal } from '../../lib/api';
import { openLaunchTerminal } from '../../lib/launch-output';
import { MV_DARK, MV_LIGHT, MV_MONO } from '../../theme/tokens';
import { Text } from '../ui/text';

/** Takes input only once the output above it is complete: the question must be there before the answer. */
export function LaunchInput({ scope, name }: { scope: string; name: string }) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  const [run, setRun] = useState<string>();
  const [value, setValue] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const connected = useConnectionState();
  useEffect(() => {
    if (!connected) return;
    let current = true;
    openLaunchTerminal(scope, name).then(
      (id) => {
        if (current) setRun(id);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
      setRun(undefined);
      setFailed(false);
    };
  }, [scope, name, attempt, connected]);

  async function submit() {
    if (!run || busy) return;
    setBusy(true);
    try {
      await writeLaunchTerminal(scope, name, run, value + '\r');
      setValue('');
    } catch {
      setRun(undefined);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (failed)
    return (
      <Pressable testID="terminal-retry" accessibilityRole="button" onPress={() => retry(attempt + 1)}>
        <Text style={{ color: t.termFg, padding: 12 }}>Input unavailable. Retry</Text>
      </Pressable>
    );
  return (
    <TextInput
      testID="terminal-input"
      accessibilityLabel="Terminal input"
      value={value}
      onChangeText={setValue}
      onSubmitEditing={() => void submit()}
      autoCapitalize="none"
      autoCorrect={false}
      placeholder="Type a reply"
      placeholderTextColor={t.termCmt}
      editable={!!run && !busy}
      style={{ fontFamily: MV_MONO, fontSize: 13, padding: 12, color: t.termFg }}
    />
  );
}
