import { useRef, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { parsePairLink } from '../../lib/pair-link';
import { Text } from '../ui/text';
import { HEX_BLACK } from '../../theme/tokens';

export type Scan = NonNullable<ReturnType<typeof parsePairLink>>;
export type CameraModule = typeof import('expo-camera');

const ABSOLUTE_FILL = { position: 'absolute', inset: 0 } as const;
const CORNERS = [
  'left-0 top-0 rounded-tl-xl border-l-2 border-t-2',
  'right-0 top-0 rounded-tr-xl border-r-2 border-t-2',
  'bottom-0 left-0 rounded-bl-xl border-b-2 border-l-2',
  'bottom-0 right-0 rounded-br-xl border-b-2 border-r-2',
];

function CornerFrame() {
  return (
    <View className="flex-1 items-center justify-center" pointerEvents="none">
      <View style={{ width: 240, height: 240 }}>
        {CORNERS.map((corner) => (
          <View key={corner} className={`absolute size-7 border-mv-on-accent ${corner}`} />
        ))}
      </View>
    </View>
  );
}

interface Props {
  camera: CameraModule;
  cancel: () => void;
  accept: (scan: Scan) => void;
}

/** The camera over the whole screen, until it reads a pairing code. */
export function PairScanner({ camera: { CameraView }, cancel, accept }: Props) {
  const { top, bottom } = useSafeAreaInsets();
  const taken = useRef(false);
  const [error, setError] = useState('');
  function read({ data }: { data: string }) {
    if (taken.current) return;
    const scan = parsePairLink(data);
    if (!scan) {
      setError('That code didn’t work. Scan the one that shows in Connections now.');
      return;
    }
    taken.current = true;
    accept(scan);
  }
  return (
    <Modal animationType="fade" onRequestClose={cancel}>
      <View className="flex-1" style={{ backgroundColor: HEX_BLACK, paddingTop: top, paddingBottom: bottom }}>
        <CameraView
          style={ABSOLUTE_FILL}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={read}
          onMountError={() => setError('Couldn’t open the camera. Cancel and type the address instead.')}
        />
        <Pressable accessibilityRole="button" onPress={cancel} className="min-h-11 justify-center self-start px-5">
          <Text className="text-mv-17 text-mv-on-accent">Cancel</Text>
        </Pressable>
        <CornerFrame />
        <View className="min-h-16 px-7">
          {error && (
            <Text accessibilityRole="alert" className="text-center text-mv-15 text-mv-on-accent">
              {error}
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}
