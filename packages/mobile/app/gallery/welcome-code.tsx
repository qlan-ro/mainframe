import { useState } from 'react';
import { View } from 'react-native';
import { CodeStep } from '../../components/welcome/CodeStep';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GalleryWelcomeCode() {
  useForceColorScheme('light');
  const [code, setCode] = useState('AB12CD');

  if (!__DEV__) return null;

  return (
    <View className="flex-1 bg-mv-window-bg">
      <CodeStep code={code} onChangeCode={setCode} error="" loading={false} onPair={() => {}} onBack={() => {}} />
    </View>
  );
}
