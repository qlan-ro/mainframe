import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { ChevronLeft, Server, Shield } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { useServersStore } from '../../store/servers';
import { setToken } from '../../lib/auth';
import { checkWorker, pairWorker } from '../../lib/pairing';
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
  scan?: { address: string; code: string } | null;
  testID?: string;
}

/** URL-verify step feeding into the pairing-code step; on success registers the server and switches to it. */
export function AddServerSheet({ visible, onClose, scan, testID = 'add-server-sheet' }: AddServerSheetProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  const [step, setStep] = useState<Step>(scan ? 'code' : 'url');
  const [url, setUrl] = useState(scan?.address ?? '');
  const [code, setCode] = useState(scan?.code ?? '');
  const [error, setError] = useState(scan === null ? 'Invalid pairing link. Scan a new code or type the address.' : '');
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  // Nothing of the code step may carry over: an old code would send itself, an old error would accuse the URL.
  const backToUrl = () => {
    setStep('url');
    setCode('');
    setError('');
  };

  /** A swipe closes the sheet as easily as a tap beside it, so the address stays for the next opening. */
  const handleClose = () => {
    backToUrl();
    setLoading(false);
    submittingRef.current = false;
    onClose();
  };

  const handleVerify = async () => {
    const trimmedUrl = url.trim().replace(/\/+$/, '');
    if (!trimmedUrl) {
      setError('Enter your worker URL');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await checkWorker(trimmedUrl);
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
      setError('Enter the 6-character pairing code from the worker');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    setError('');
    try {
      const { token } = await pairWorker(url, trimmedCode);
      const id = useServersStore.getState().addServer({ label: hostLabel(url), host: url });
      await setToken(id, token);
      await switchServer(id);

      setUrl('');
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
        <SheetTitle title="Add worker" onClose={handleClose} testID={`${testID}-title`} />
      ) : (
        <View className="flex-row items-center justify-between px-2.5 pb-2.5 pt-0.5">
          <Pressable
            testID={`${testID}-back`}
            accessibilityRole="button"
            onPress={backToUrl}
            className="min-h-11 flex-row items-center gap-0.5 p-1.5"
          >
            <ChevronLeft size={22} strokeWidth={2.5} color={t.accent} />
            <Text className="text-[17px] text-mv-accent">Back</Text>
          </Pressable>
        </View>
      )}

      {step === 'url' ? (
        <View className="flex-1 px-5">
          <Text className="mb-3 text-mv-14 text-mv-text-2">
            Scan the code in Remote access with your phone’s Camera app, or enter the address below.
          </Text>
          <Text style={{ letterSpacing: 0.03 * 13 }} className="px-1 pb-[7px] text-[13px] uppercase text-mv-text-3">
            Worker URL
          </Text>
          <View className="flex-row items-center gap-2.5 rounded-r11 border-hairline border-mv-border bg-mv-content px-4 py-[13px]">
            <BottomSheetTextInput
              testID={`${testID}-url-input`}
              accessibilityLabel="Worker URL"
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
            Copy the permanent URL from Remote access in the worker’s settings. A temporary one changes when the worker
            restarts.
          </Text>
          <View className="flex-row items-center gap-1.5 px-1 pt-4">
            <Shield size={13} color={t.text4} />
            <Text className="text-[12px] text-mv-text-4">Encrypted over your Cloudflare tunnel.</Text>
          </View>
          {error ? (
            <Text
              testID={`${testID}-error`}
              accessibilityRole="alert"
              className="pt-2 text-center text-[13px] text-mv-red"
            >
              {error}
            </Text>
          ) : null}
          <View className="mt-5">
            <Btn
              testID={`${testID}-verify`}
              kind="primary"
              accessibilityLabel="Verify"
              onPress={handleVerify}
              disabled={loading}
            >
              {loading ? <Spin testID={`${testID}-verify-spin`} color={MV_LIGHT.onAccent} size={18} /> : 'Verify'}
            </Btn>
          </View>
        </View>
      ) : (
        <View className="flex-1 items-center px-7">
          <Text className="mb-4 max-w-[260px] text-center text-[15px] leading-[21px] text-mv-text-2">
            {scan
              ? 'Check this address against the one on your computer before pairing.'
              : 'Enter the pairing code shown on the worker'}
          </Text>
          {scan && <Text className="mb-3 text-mv-14 text-mv-text">{url}</Text>}
          <PairCodeInput
            InputComponent={BottomSheetTextInput}
            value={code}
            onChange={setCode}
            onComplete={scan ? undefined : handlePair}
          />
          {error ? (
            <Text
              testID={`${testID}-code-error`}
              accessibilityRole="alert"
              className="mt-3 text-center text-[13px] text-mv-red"
            >
              {error}
            </Text>
          ) : null}
          <View className="mt-6 w-full">
            <Btn
              testID={`${testID}-pair`}
              kind="primary"
              accessibilityLabel="Pair"
              onPress={handlePair}
              disabled={loading}
            >
              {loading ? <Spin testID={`${testID}-pair-spin`} color={MV_LIGHT.onAccent} size={18} /> : 'Pair'}
            </Btn>
          </View>
        </View>
      )}
    </Sheet>
  );
}
