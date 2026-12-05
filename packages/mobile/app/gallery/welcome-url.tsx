import { useState } from 'react';
import { View } from 'react-native';
import { UrlStep } from '../../components/welcome/UrlStep';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GalleryWelcomeUrl() {
  useForceColorScheme('light');
  const [url, setUrl] = useState('');

  if (!__DEV__) return null;

  return (
    <View className="flex-1 bg-mv-window-bg">
      <UrlStep url={url} onChangeUrl={setUrl} error="" loading={false} onConnect={() => {}} />
    </View>
  );
}
