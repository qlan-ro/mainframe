import { useEffect, useEffectEvent, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { Lock, TriangleAlert } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { PairCodeInput } from '../PairCodeInput';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { pairWorker } from '../../lib/pairing';
import { setToken } from '../../lib/auth';
import { daemonClient } from '../../lib/daemon-client';
import { switchServer } from '../../lib/switch-server';
import { replacePairing } from '../../store/replace-pairing';
import { useServersStore, type Server } from '../../store/servers';

interface RepairSheetProps {
  visible: boolean;
  server: Server | null;
  onClose: () => void;
}

function workerAddress(value: string) {
  const trimmed = value.trim().replace(/\/+$/, '');
  const address = /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
  try {
    const url = new URL(address);
    if (url.hostname && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/')
      return url.origin;
  } catch {
    return null;
  }
  return null;
}

async function repair(server: Server, host: string, code: string): Promise<void> {
  const { token } = await pairWorker(host, code);
  if (host !== workerAddress(server.host)) {
    const id = await replacePairing(server, host, token);
    if (useServersStore.getState().activeId === id) {
      void switchServer(id).catch(() => {
        const store = useServersStore.getState();
        if (store.activeId === id && store.status[id] === 'connecting') store.setStatus(id, 'unreachable');
      });
    }
    return;
  }
  await setToken(server.id, token);
  useServersStore.getState().setStatus(server.id, 'connected');
  useServersStore.getState().setDisconnected(server.id, false);
  if (useServersStore.getState().activeId === server.id) {
    daemonClient.connectTo({ id: server.id, host: server.host }).catch(() => {});
  }
}

function Guidance({ error, hint }: { error?: string; hint: string }) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className="mt-2 flex-row items-center justify-center gap-1">
      {error && <TriangleAlert size={15} color={t.red} />}
      <Text
        testID={error ? 'repair-sheet-error' : undefined}
        accessibilityRole={error ? 'alert' : undefined}
        className="shrink text-center text-mv-13"
        style={{ color: error ? t.red : t.text3 }}
      >
        {error || hint}
      </Text>
    </View>
  );
}

function Submit({ label, loading, handleRepair }: { label: string; loading: boolean; handleRepair: () => void }) {
  return (
    <View className="mt-5">
      <Btn testID="repair-sheet-submit" kind="primary" accessibilityLabel={label} onPress={handleRepair} busy={loading}>
        <View className="flex-row items-center gap-1.5">
          {loading ? (
            <Spin testID="repair-sheet-spin" color={MV_LIGHT.onAccent} size={18} />
          ) : (
            <Lock size={16} color={MV_LIGHT.onAccent} />
          )}
          <Text className="text-mv-17 font-semibold text-mv-on-accent">{label}</Text>
        </View>
      </Btn>
    </View>
  );
}

function useRepair(server: Server, onClose: () => void) {
  const [address, setAddress] = useState(server.host);
  const [code, setCode] = useState('');
  const [error, setError] = useState<{ address?: string; code?: string }>({});
  const [paired, setPaired] = useState(false);
  const label = paired ? 'Paired' : error.address || error.code ? 'Try again' : 'Pair again';
  const [loading, setLoading] = useState(false);

  const handleRepair = async () => {
    if (loading || paired) return;
    const host = workerAddress(address);
    if (!host) return setError({ address: 'Enter a worker address without a path.' });
    if (code.length !== 6) {
      setError({ code: 'Enter all 6 characters of the pairing code.' });
      return;
    }
    setLoading(true);
    setError({});
    try {
      await repair(server, host, code);
      setLoading(false);
      setPaired(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Pairing failed. Get a new code and try again.';
      setError(message.includes('reach this worker') ? { address: message } : { code: message });
      setLoading(false);
    }
  };

  const finish = useEffectEvent(onClose);
  useEffect(() => {
    if (!paired) return;
    const timer = setTimeout(finish, 700);
    return () => clearTimeout(timer);
  }, [paired]);
  return {
    locked: loading || paired,
    label,
    address,
    setAddress,
    code,
    setCode,
    error,
    setError,
    loading,
    handleRepair,
  };
}

export function RepairSheet({ server, visible, onClose }: RepairSheetProps) {
  return (
    <Sheet scroll visible={visible} onClose={onClose} testID="repair-sheet">
      {server && visible && <RepairForm key={server.id} server={server} onClose={onClose} />}
    </Sheet>
  );
}

function RepairForm({ server, onClose }: { server: Server; onClose: () => void }) {
  const { locked, label, address, setAddress, code, setCode, error, setError, loading, handleRepair } = useRepair(
    server,
    onClose,
  );
  return (
    <>
      <SheetTitle title={`Pair ${server.label} again`} onClose={onClose} testID="repair-sheet-title" />
      <View className="px-5">
        <View className="flex-row items-center gap-2 rounded-r11 border-hairline border-mv-border bg-mv-content px-3 py-2.5">
          <BottomSheetTextInput
            testID="repair-address"
            accessibilityLabel="Worker address"
            className="min-h-11 flex-1 font-mono text-mv-14 text-mv-text"
            value={address}
            onChangeText={(value) => {
              setAddress(value);
              setCode('');
              setError({});
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            editable={!locked}
          />
        </View>
        <Guidance error={error.address} hint="Use the worker address without a path." />
        <Text className="mt-4 mb-4 text-center text-mv-14 leading-5 text-mv-text-2">
          On the worker, open <Text className="font-semibold text-mv-text">Remote Access → Generate pairing code</Text>.
          It&apos;s valid for 5 minutes.
        </Text>
        <PairCodeInput
          InputComponent={BottomSheetTextInput}
          value={code}
          onChange={(value) => {
            if (!locked) {
              setCode(value);
              setError({});
            }
          }}
          onComplete={handleRepair}
        />
        <Guidance error={error.code} hint="Enter 6 letters or numbers." />
        <Submit label={label} loading={loading} handleRepair={handleRepair} />
      </View>
    </>
  );
}
