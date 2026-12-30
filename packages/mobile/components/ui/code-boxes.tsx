import { View } from 'react-native';
import { Text } from './text';

const BOX_COUNT = 6;

interface CodeBoxesProps {
  chars?: string[];
  focus?: number;
  testID?: string;
}

export function CodeBoxes({ chars = [], focus, testID = 'code-boxes' }: CodeBoxesProps) {
  const cells = Array.from({ length: BOX_COUNT }, (_, i) => chars[i] ?? '');

  return (
    // The field over the boxes reads the code out.
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="w-full flex-row justify-center gap-2"
    >
      {cells.map((ch, i) => (
        <View
          key={i}
          testID={`${testID}-${i}`}
          className={`h-[58px] w-[46px] items-center justify-center rounded-r11 bg-mv-content ${
            i === focus ? 'border-2 border-mv-accent' : 'border-hairline border-mv-border'
          }`}
        >
          <Text className="font-mono text-mv-28 font-bold text-mv-text">{ch}</Text>
        </View>
      ))}
    </View>
  );
}
