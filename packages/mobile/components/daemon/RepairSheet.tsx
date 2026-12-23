import { confirmDevicePairing } from '@qlan-ro/mainframe-client-core/api/device-auth';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { Text } from '../ui/text';
import { Check, Lock } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { PairCodeInput } from '../PairCodeInput';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { getDeviceUuid } from '../../lib/device-id';
import { setToken } from '../../lib/auth';
import { daemonClient } from '../../lib/daemon-client';
import { useServersStore, type Server } from '../../store/servers';

interface RepairSheetProps {
  visible: boolean;
  server: Server | null;
  onClose: () => void;
}

/** Re-pairs a specific server's token directly against its host — never the active-server baseUrl. */
async function repair(server: Server, code: string): Promise<void> {
  const clientDeviceId = await getDeviceUuid();
  const { token } = await confirmDevicePairing(
    server.host,
    {
      pairingCode: code,
      deviceName: `${Platform.OS} device`,
      clientDeviceId,
    },
    fetch,
  );
  if (!token) throw new Error('No token received');

  await setToken(server.id, token);
  useServersStore.getState().setStatus(server.id, 'connected');
  useServersStore.getState().setDisconnected(server.id, false);
  if (useServersStore.getState().activeId === server.id) {
    daemonClient.connectTo({ id: server.id, host: server.host }).catch(() => {});
  }
}

export function RepairSheet({ visible, server, onClose }: RepairSheetProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleClose = () => {
    setCode('');
    setError('');
    setLoading(false);
    onClose();
  };

  const handleRepair = async () => {
    if (!server) return;
    if (code.length !== 6) {
      setError('Enter the 6-character pairing code from the worker');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await repair(server, code);
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-pairing failed');
      setLoading(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={handleClose} testID="repair-sheet">
      <SheetTitle
        title={server ? `Re-pair ${server.label}` : 'Re-pair'}
        onClose={handleClose}
        testID="repair-sheet-title"
      />
      {server ? (
        <View className="flex-1 px-5">
          <View className="mb-5 flex-row items-center gap-2 rounded-r11 border-hairline border-mv-border bg-mv-content px-3 py-2.5">
            <Check size={15} color={t.green} strokeWidth={2.4} />
            <Text numberOfLines={1} className="flex-1 font-mono text-mv-13 text-mv-text-2">
              {server.host}
            </Text>
            <Lock size={14} color={t.text4} />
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
              accessibilityLabel="Re-pair"
              onPress={handleRepair}
              disabled={loading}
            >
              {loading ? (
                <Spin testID="repair-sheet-spin" color={MV_LIGHT.onAccent} size={18} />
              ) : (
                <View className="flex-row items-center gap-1.5">
                  <Lock size={16} color={MV_LIGHT.onAccent} />
                  <Text className="text-mv-17 font-semibold text-mv-on-accent">Re-pair</Text>
                </View>
              )}
            </Btn>
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}
