import { router } from 'expo-router';
import { PairChoice } from '../daemon/PairChoice';
import { usePairLink } from '../../lib/pair-link';
import { ScrollView, View } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { WifiOff } from 'lucide-react-native';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import { MV_LIGHT } from '../../theme/tokens';
import { BrandMark } from './BrandMark';

interface UrlStepProps {
  url: string;
  onChangeUrl: (next: string) => void;
  error: string;
  loading: boolean;
  onConnect: () => void;
  onInvitation?: () => void;
}

export function UrlStep(props: UrlStepProps) {
  const { onInvitation, loading } = props;
  return (
    <ScrollView
      // Large text and the keyboard leave less room than the form needs.
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 28 }}
    >
      <BrandMark />
      <View className="w-full">
        <PairChoice
          onScan={(scan) => {
            usePairLink.setState((s) => ({ scan, scannedHere: true, revision: s.revision + 1 }));
            router.replace('/(tabs)/settings');
          }}
        >
          <ManualAddress {...props} />
        </PairChoice>
        {onInvitation && (
          <View className="mt-2.5">
            <Btn testID="welcome-invitation" onPress={onInvitation} disabled={loading}>
              Open an invitation
            </Btn>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

function ManualAddress({ url, onChangeUrl, error, loading, onConnect }: UrlStepProps) {
  return (
    <>
      <Text className="px-4 pb-[7px] text-mv-13 uppercase text-mv-text-3" style={{ letterSpacing: 0.03 * 13 }}>
        Worker URL
      </Text>
      <View
        className={`rounded-r11 bg-mv-content px-4 py-[13px] ${
          error ? 'border-2 border-mv-red' : 'border-hairline border-mv-border'
        }`}
      >
        <TextInput
          testID="welcome-url-input"
          accessibilityLabel="Worker URL"
          className="text-mv-15 font-mono text-mv-text"
          placeholder="https://your-tunnel.trycloudflare.com"
          placeholderTextColor={MV_LIGHT.text4}
          value={url}
          onChangeText={onChangeUrl}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          editable={!loading}
        />
      </View>
      <AddressHelp error={error} />
      <View className="mt-5">
        <Btn
          testID="welcome-connect-button"
          kind="primary"
          accessibilityLabel="Connect"
          onPress={onConnect}
          disabled={loading}
        >
          {loading ? <Spin testID="welcome-connect-spin" color={MV_LIGHT.onAccent} size={18} /> : 'Connect'}
        </Btn>
      </View>
    </>
  );
}
function AddressHelp({ error }: { error: string }) {
  return error ? (
    <View className="flex-row items-center gap-1.5 px-4 pt-2">
      <WifiOff size={13} color={MV_LIGHT.red} />
      <Text
        testID="welcome-url-error"
        accessibilityRole="alert"
        className="flex-1 text-mv-13"
        style={{ color: MV_LIGHT.red }}
      >
        {error}
      </Text>
    </View>
  ) : (
    <Text className="px-4 pt-[7px] text-mv-13 leading-[18px] text-mv-text-3">
      In Mainframe’s settings on your computer, open Connections and press Pair….
    </Text>
  );
}
