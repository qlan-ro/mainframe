import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import { PairCodeInput } from '../PairCodeInput';
import { MV_LIGHT } from '../../theme/tokens';
import { BrandMark } from './BrandMark';

interface CodeStepProps {
  code: string;
  onChangeCode: (next: string) => void;
  error: string;
  loading: boolean;
  onPair: () => void;
  onBack: () => void;
}

function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      testID="welcome-back-button"
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-0.5 p-1.5"
    >
      <ChevronLeft size={24} strokeWidth={2.5} color={MV_LIGHT.accent} />
      <Text className="text-mv-17" style={{ color: MV_LIGHT.accent }}>
        Back
      </Text>
    </Pressable>
  );
}

export function CodeStep({ code, onChangeCode, error, loading, onPair, onBack }: CodeStepProps) {
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1">
      <View className="flex-row items-center px-2.5 pt-1" style={{ paddingTop: insets.top + 4 }}>
        <BackButton onPress={onBack} />
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 28,
          paddingBottom: 44,
        }}
      >
        <BrandMark />
        <Text
          className="mb-[18px] max-w-[260px] text-center text-mv-15 leading-[21px]"
          style={{ color: MV_LIGHT.text2 }}
        >
          Enter the pairing code shown on your computer
        </Text>
        <PairCodeInput value={code} onChange={onChangeCode} onComplete={onPair} />
        {error ? (
          <Text
            testID="welcome-code-error"
            accessibilityRole="alert"
            className="mt-3 text-center text-mv-13"
            style={{ color: MV_LIGHT.red }}
          >
            {error}
          </Text>
        ) : null}
        <View className="mt-6 w-full">
          <Btn
            testID="welcome-pair-button"
            kind="primary"
            accessibilityLabel="Pair"
            onPress={onPair}
            disabled={loading}
          >
            {loading ? <Spin testID="welcome-pair-spin" color={MV_LIGHT.onAccent} size={18} /> : 'Pair'}
          </Btn>
        </View>
      </ScrollView>
    </View>
  );
}
