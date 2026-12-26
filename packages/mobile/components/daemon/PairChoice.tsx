import { useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { parsePairLink } from '../../lib/pair-link';
import { Text } from '../ui/text';
import { Btn } from '../ui/btn';

type Scan = NonNullable<ReturnType<typeof parsePairLink>>;
type CameraModule = typeof import('expo-camera');

function Scanner({
  camera: { CameraView },
  cancel,
  accept,
}: {
  camera: CameraModule;
  cancel: () => void;
  accept: (scan: Scan) => void;
}) {
  const taken = useRef(false);
  const [error, setError] = useState('');
  function read({ data }: { data: string }) {
    if (taken.current) return;
    const scan = parsePairLink(data);
    if (!scan) {
      setError('That code didn’t work. Scan a new code from Remote access.');
      return;
    }
    taken.current = true;
    accept(scan);
  }
  return (
    <View className="gap-3">
      <CameraView
        style={{ height: 280 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={read}
        onMountError={() => setError('Couldn’t open the camera. Cancel and type the address instead.')}
      />
      {error && (
        <Text accessibilityRole="alert" className="text-mv-14 text-mv-red">
          {error}
        </Text>
      )}
      <Btn onPress={cancel}>Cancel</Btn>
    </View>
  );
}

export function PairChoice({ children, onScan }: { children: ReactNode; onScan: (scan: Scan) => void }) {
  const [typing, type] = useState(false);
  const [camera, show] = useState<CameraModule>();
  const [asking, ask] = useState(false);
  const [error, fail] = useState('');
  async function start() {
    ask(true);
    fail('');
    try {
      const module = await import('expo-camera');
      if ((await module.Camera.requestCameraPermissionsAsync()).granted) show(module);
      else fail('Camera access is off. Allow it in your phone settings or type the address.');
    } catch {
      fail('Couldn’t open the camera. Type the address instead.');
    } finally {
      ask(false);
    }
  }
  if (typing) return children;
  if (camera) return <Scanner camera={camera} cancel={() => show(undefined)} accept={onScan} />;
  return (
    <View className="gap-3">
      <Text className="text-center text-mv-15 text-mv-text-2">
        On your computer, open Remote access in Settings and generate a pairing code.
      </Text>
      {error && (
        <Text accessibilityRole="alert" className="text-mv-14 text-mv-red">
          {error}
        </Text>
      )}
      <Btn kind="primary" disabled={asking} onPress={start}>
        Scan the code
      </Btn>
      <Btn disabled={asking} onPress={() => type(true)}>
        Type it instead
      </Btn>
    </View>
  );
}
