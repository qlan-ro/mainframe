import { useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { ChevronLeft, Server, Shield } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { useServersStore } from '../../store/servers';
import { setToken } from '../../lib/auth';
import { getDeviceUuid } from '../../lib/device-id';
import { switchServer } from '../../lib/switch-server';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import { PairCodeInput } from '../PairCodeInput';

function hostLabel(url: string): string {
  return url.replace(/^\w+:\/\//, '').replace(/[/:].*$/, '') || url;
}

type Step = 'url' | 'code';

interface AddServerSheetProps {
  visible: boolean;
  onClose: () => void;
  testID?: string;
}

/** URL-verify step feeding into the pairing-code step; on success registers the server and switches to it. */
export function AddServerSheet({ visible, onClose, testID = 'add-server-sheet' }: AddServerSheetProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  const [step, setStep] = useState<Step>('url');
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  const reset = () => {
    setStep('url');
    setUrl('');
    setCode('');
    setError('');
    setLoading(false);
    submittingRef.current = false;
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleVerify = async () => {
    const trimmedUrl = url.trim().replace(/\/+$/, '');
    if (!trimmedUrl) {
      setError('Enter your server URL');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${trimmedUrl}/health`);
      if (!res.ok) throw new Error('Server not reachable — check the tunnel is running');
      setUrl(trimmedUrl);
      setStep('code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed');
    } finally {
      setLoading(false);
    }
  };

  const handlePair = async () => {
    if (submittingRef.current) return;
    const trimmedCode = code.trim().toUpperCase();
    if (trimmedCode.length !== 6) {
      setError('Enter the 6-character pairing code from the server');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    setError('');
    try {
      const clientDeviceId = await getDeviceUuid();
      const res = await fetch(`${url}/api/auth/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairingCode: trimmedCode, deviceName: `${Platform.OS} device`, clientDeviceId }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }

      const data = await res.json();
      const token = data.data?.token;
      if (!token) throw new Error('No token received');

      const id = useServersStore.getState().addServer({ label: hostLabel(url), host: url });
      await setToken(id, token);
      await switchServer(id);

      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing failed');
      submittingRef.current = false;
    } finally {
      setLoading(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={handleClose} testID={testID}>
      {step === 'url' ? (
        <SheetTitle title="Add server" onClose={handleClose} testID={`${testID}-title`} />
      ) : (
        <View className="flex-row items-center justify-between px-2.5 pb-2.5 pt-0.5">
          <Pressable
            testID={`${testID}-back`}
            onPress={() => setStep('url')}
            className="flex-row items-center gap-0.5 p-1.5"
          >
            <ChevronLeft size={22} strokeWidth={2.5} color={t.accent} />
            <Text className="text-[17px] text-mv-accent">Back</Text>
          </Pressable>
        </View>
      )}

      {step === 'url' ? (
        <View className="flex-1 px-5">
          <Text style={{ letterSpacing: 0.03 * 13 }} className="px-1 pb-[7px] text-[13px] uppercase text-mv-text-3">
            Server URL
          </Text>
          <View className="flex-row items-center gap-2.5 rounded-r11 border-hairline border-mv-border bg-mv-content px-4 py-[13px]">
            <BottomSheetTextInput
              testID={`${testID}-url-input`}
              className="flex-1 font-mono text-[15px] text-mv-text"
              placeholder="https://your-tunnel.trycloudflare.com"
              placeholderTextColor={t.text4}
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!loading}
            />
            <Server size={16} color={t.text4} />
          </View>
          <Text className="px-1 pt-2 text-[13px] leading-[18px] text-mv-text-3">
            Use the <Text className="font-semibold text-mv-text-2">named tunnel</Text> URL from the server's Remote
            Access settings — quick tunnels rotate on restart.
          </Text>
          <View className="flex-row items-center gap-1.5 px-1 pt-4">
            <Shield size={13} color={t.text4} />
            <Text className="text-[12px] text-mv-text-4">Encrypted over your Cloudflare tunnel.</Text>
          </View>
          {error ? (
            <Text testID={`${testID}-error`} className="pt-2 text-center text-[13px] text-mv-red">
              {error}
            </Text>
          ) : null}
          <View className="mt-5">
            <Btn testID={`${testID}-verify`} kind="primary" onPress={handleVerify} disabled={loading}>
              {loading ? <Spin testID={`${testID}-verify-spin`} color={MV_LIGHT.onAccent} size={18} /> : 'Verify'}
            </Btn>
          </View>
        </View>
      ) : (
        <View className="flex-1 items-center px-7">
          <Text className="mb-4 max-w-[260px] text-center text-[15px] leading-[21px] text-mv-text-2">
            Enter the pairing code shown on the server
          </Text>
          <PairCodeInput
            InputComponent={BottomSheetTextInput}
            value={code}
            onChange={setCode}
            onComplete={handlePair}
          />
          {error ? (
            <Text testID={`${testID}-code-error`} className="mt-3 text-center text-[13px] text-mv-red">
              {error}
            </Text>
          ) : null}
          <View className="mt-6 w-full">
            <Btn testID={`${testID}-pair`} kind="primary" onPress={handlePair} disabled={loading}>
              {loading ? <Spin testID={`${testID}-pair-spin`} color={MV_LIGHT.onAccent} size={18} /> : 'Pair'}
            </Btn>
          </View>
        </View>
      )}
    </Sheet>
  );
}
