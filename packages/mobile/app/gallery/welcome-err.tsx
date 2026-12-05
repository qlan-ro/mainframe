import { useState } from 'react';
import { View } from 'react-native';
import { UrlStep } from '../../components/welcome/UrlStep';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GalleryWelcomeErr() {
  useForceColorScheme('light');
  const [url, setUrl] = useState('https://unreachable.example.com');

  if (!__DEV__) return null;

  return (
    <View className="flex-1 bg-mv-window-bg">
      <UrlStep
        url={url}
        onChangeUrl={setUrl}
        error="Daemon not reachable — check the tunnel is running"
        loading={false}
        onConnect={() => {}}
      />
    </View>
  );
}
