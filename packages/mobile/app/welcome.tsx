import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { router } from 'expo-router';
import { Uniwind } from 'uniwind';
import { setAuthToken, setDaemonUrl, setDeviceId } from '../lib/auth';
import { cloudOrigin } from '../lib/cloud/account';
import { daemonClient } from '../lib/daemon-client';
import { checkWorker, pairWorker } from '../lib/pairing';
import { useSettingsStore } from '../store/settings';
import { UrlStep } from '../components/welcome/UrlStep';
import { CodeStep } from '../components/welcome/CodeStep';

type Step = 'url' | 'code';

/** Onboarding is a fixed warm-paper light card regardless of the device/app appearance setting. */
function useForceLightScheme() {
  useEffect(() => {
    Uniwind.setTheme('light');
    return () => Uniwind.setTheme(useSettingsStore.getState().appearance);
  }, []);
}

export default function WelcomeScreen() {
  useForceLightScheme();

  const [step, setStep] = useState<Step>('url');
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleConnect = async () => {
    const trimmedUrl = url.trim().replace(/\/+$/, '');
    if (!trimmedUrl) {
      setError('Enter your worker URL');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await checkWorker(trimmedUrl);
      await setDaemonUrl(trimmedUrl);
      setStep('code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed');
    } finally {
      setLoading(false);
    }
  };

  const submittingRef = useRef(false);

  const handlePair = async () => {
    if (submittingRef.current) return;
    const trimmedCode = code.trim().toUpperCase();
    if (trimmedCode.length !== 6) {
      setError('Enter the 6-character pairing code from your computer');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    setError('');

    try {
      const daemonUrl = url.trim().replace(/\/+$/, '');
      const { token, deviceId: deviceIdVal } = await pairWorker(daemonUrl, trimmedCode);
      await setAuthToken(token);
      if (deviceIdVal) await setDeviceId(deviceIdVal);
      await daemonClient.connect();
      router.replace('/(tabs)/sessions');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing failed');
      submittingRef.current = false;
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    setStep('url');
    setCode('');
    setError('');
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-mv-window-bg" behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View testID="welcome-screen" className="flex-1">
        {step === 'url' ? (
          <UrlStep
            url={url}
            onChangeUrl={setUrl}
            error={error}
            loading={loading}
            onConnect={handleConnect}
            onInvitation={cloudOrigin() ? () => router.push('/invite') : undefined}
          />
        ) : (
          <CodeStep
            code={code}
            onChangeCode={setCode}
            error={error}
            loading={loading}
            onPair={handlePair}
            onBack={handleBack}
          />
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
