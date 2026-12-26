import { useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { Lock } from 'lucide-react-native';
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

async function repair(server: Server, address: string, code: string): Promise<void> {
  const host = workerAddress(address);
  if (!host) throw new Error('Enter the worker address from Remote Access.');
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

function Submit({ error, loading, handleRepair }: { error: string; loading: boolean; handleRepair: () => void }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <>
      {error ? (
        <Text
          testID="repair-sheet-error"
          accessibilityRole="alert"
          className="mt-2 text-center text-mv-13"
          style={{ color: t.red }}
        >
          {error}
        </Text>
      ) : null}
      <View className="mt-5">
        <Btn
          testID="repair-sheet-submit"
          kind="primary"
          accessibilityLabel="Pair again"
          onPress={handleRepair}
          disabled={loading}
        >
          {loading ? (
            <Spin testID="repair-sheet-spin" color={MV_LIGHT.onAccent} size={18} />
          ) : (
            <View className="flex-row items-center gap-1.5">
              <Lock size={16} color={MV_LIGHT.onAccent} />
              <Text className="text-mv-17 font-semibold text-mv-on-accent">Pair again</Text>
            </View>
          )}
        </Btn>
      </View>
    </>
  );
}

function useRepair({ server, onClose }: RepairSheetProps) {
  const [address, setAddress] = useState<string>();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleClose = () => {
    setAddress(undefined);
    setCode('');
    setError('');
    setLoading(false);
    onClose();
  };

  const handleRepair = async () => {
    if (!server || loading) return;
    if (code.length !== 6) {
      setError('Enter the 6-character pairing code from the worker');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await repair(server, address ?? server.host, code);
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing failed');
      setLoading(false);
    }
  };

  return { address, setAddress, code, setCode, error, setError, loading, handleClose, handleRepair };
}

export function RepairSheet(props: RepairSheetProps) {
  const { server, visible } = props;
  const { address, setAddress, code, setCode, error, setError, loading, handleClose, handleRepair } = useRepair(props);
  return (
    <Sheet visible={visible} onClose={handleClose} testID="repair-sheet">
      <SheetTitle
        title={server ? `Pair ${server.label} again` : 'Pair again'}
        onClose={handleClose}
        testID="repair-sheet-title"
      />
      {server ? (
        <View className="flex-1 px-5">
          <View className="mb-5 flex-row items-center gap-2 rounded-r11 border-hairline border-mv-border bg-mv-content px-3 py-2.5">
            <BottomSheetTextInput
              testID="repair-address"
              accessibilityLabel="Worker address"
              className="min-h-11 flex-1 font-mono text-mv-14 text-mv-text"
              value={address ?? server.host}
              onChangeText={(value) => {
                setAddress(value);
                setCode('');
                setError('');
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!loading}
            />
          </View>
          <Text className="mb-4 text-center text-mv-14 leading-5 text-mv-text-2">
            On the worker, open{' '}
            <Text className="font-semibold text-mv-text">Remote Access → Generate pairing code</Text>. It&apos;s valid
            for 5 minutes.
          </Text>
          <PairCodeInput
            InputComponent={BottomSheetTextInput}
            value={code}
            onChange={setCode}
            onComplete={handleRepair}
          />
          <Submit error={error} loading={loading} handleRepair={handleRepair} />
        </View>
      ) : null}
    </Sheet>
  );
}
