import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { Btn } from '../ui/btn';
import { PairScanner, type CameraModule, type Scan } from './PairScanner';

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
  if (camera) return <PairScanner camera={camera} cancel={() => show(undefined)} accept={onScan} />;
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
