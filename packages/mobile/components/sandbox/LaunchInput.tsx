import { useEffect, useState } from 'react';
import { Pressable, TextInput } from 'react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, MV_MONO } from '../../theme/tokens';
import { Text } from '../ui/text';

export function LaunchInput({ scope, name }: { scope: string; name: string }) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  const [run, setRun] = useState<string>();
  const [value, setValue] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    void import('../../lib/api')
      .then((api) => api.attachLaunchTerminal(scope, name))
      .then(
        (id) => {
          if (current) setRun(id);
        },
        () => {
          if (current) setFailed(true);
        },
      );
    return () => {
      current = false;
    };
  }, [scope, name, attempt]);

  async function submit() {
    if (!run || busy) return;
    setBusy(true);
    try {
      const api = await import('../../lib/api');
      await api.writeLaunchTerminal(scope, name, run, value + '\r');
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
      <Pressable
        testID="terminal-retry"
        accessibilityRole="button"
        onPress={() => {
          setFailed(false);
          retry(attempt + 1);
        }}
      >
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
