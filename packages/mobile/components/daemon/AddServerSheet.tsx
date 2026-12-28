import { PairChoice } from './PairChoice';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { ChevronLeft, Server } from 'lucide-react-native';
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

type Step = 'url' | 'code' | 'scanned';

interface AddServerSheetProps {
  visible: boolean;
  onClose: () => void;
  scan?: { address: string; code: string } | null;
  /** The scan came from this app's own camera, so it pairs at once. */
  scannedHere?: boolean;
  testID?: string;
}

function usePairForm({ scan, onClose, testID = 'add-server-sheet' }: AddServerSheetProps) {
  const [step, setStep] = useState<Step>(scan ? 'scanned' : 'url');
  const [url, setUrl] = useState(scan?.address ?? '');
  const [code, setCode] = useState(scan?.code ?? '');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const backToUrl = () => {
    setStep('url');
    setCode('');
    setError('');
  };

  const handleClose = () => {
    backToUrl();
    setLoading(false);
    onClose();
  };

  return {
    testID,
    step,
    setStep,
    url,
    setUrl,
    code,
    setCode,
    error,
    setError,
    loading,
    setLoading,
    backToUrl,
    handleClose,
  };
}

type Form = ReturnType<typeof usePairForm>;

function PairError({ testID, error }: { testID: string; error: string }) {
  if (!error) return null;
  return (
    <Text testID={testID} accessibilityRole="alert" className="mt-3 text-center text-mv-13 text-mv-red">
      {error}
    </Text>
  );
}

function AddressForm({ form }: { form: Form }) {
  const { url, setUrl, setError, setLoading, setStep } = form;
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

  return <AddressFields form={form} verify={handleVerify} />;
}

function AddressFields({ form, verify: handleVerify }: { form: Form; verify: () => void }) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  const { testID, url, setUrl, error, loading } = form;
  return (
    <>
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
      <Text className="pt-2 text-mv-13 text-mv-text-3">
        Copy the address from Remote access in the worker’s settings.
      </Text>
      <PairError testID={`${testID}-error`} error={error} />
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
    </>
  );
}

async function registerWorker(url: string, code: string) {
  const { token } = await pairWorker(url, code);
  const id = useServersStore.getState().addServer({ label: hostLabel(url), host: url });
  await setToken(id, token);
  await switchServer(id);
}

function usePairWorker({ setUrl, setError, setLoading, handleClose }: Form) {
  const submittingRef = useRef(false);
  return async (url: string, code: string) => {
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
      await registerWorker(url, trimmedCode);
      setUrl('');
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing failed');
      submittingRef.current = false;
    } finally {
      setLoading(false);
    }
  };
}

function ConfirmCode({ form, pair }: { form: Form; pair: ReturnType<typeof usePairWorker> }) {
  const { testID, step, url, code, setCode, error, loading } = form;
  const scanned = step === 'scanned';
  const handlePair = () => void pair(url, code);
  return (
    <View className="flex-1 items-center px-7">
      <Text className="mb-4 max-w-[260px] text-center text-[15px] leading-[21px] text-mv-text-2">
        {scanned && loading
          ? 'Pairing with this worker…'
          : scanned
            ? 'Check this address against the one on your computer before pairing.'
            : 'Enter the pairing code shown on the worker'}
      </Text>
      {scanned && <Text className="mb-3 text-mv-14 text-mv-text">{url}</Text>}
      <PairCodeInput
        InputComponent={BottomSheetTextInput}
        value={code}
        onChange={setCode}
        onComplete={scanned ? undefined : handlePair}
      />
      <PairError testID={`${testID}-code-error`} error={error} />
      <View className="mt-6 w-full">
        <Btn testID={`${testID}-pair`} kind="primary" accessibilityLabel="Pair" onPress={handlePair} disabled={loading}>
          {loading ? <Spin testID={`${testID}-pair-spin`} color={MV_LIGHT.onAccent} size={18} /> : 'Pair'}
        </Btn>
      </View>
    </View>
  );
}

export function AddServerSheet(props: AddServerSheetProps) {
  const form = usePairForm(props);
  const pair = usePairWorker(form);
  const { visible, scan, scannedHere } = props;
  function pairScanned({ address, code }: NonNullable<AddServerSheetProps['scan']>) {
    form.setUrl(address);
    form.setCode(code);
    form.setStep('scanned');
    void pair(address, code);
  }
  const pairOnOpen = useEffectEvent(() => {
    if (scan && scannedHere) pairScanned(scan);
  });
  useEffect(() => pairOnOpen(), []);
  const { testID, step, handleClose, backToUrl } = form;
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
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
          {scan === null && (
            <Text accessibilityRole="alert" className="mb-3 text-mv-14 text-mv-red">
              Invalid pairing link. Scan a new code or type the address.
            </Text>
          )}
          {visible && (
            <PairChoice onScan={pairScanned}>
              <AddressForm form={form} />
            </PairChoice>
          )}
        </View>
      ) : (
        <ConfirmCode form={form} pair={pair} />
      )}
    </Sheet>
  );
}
