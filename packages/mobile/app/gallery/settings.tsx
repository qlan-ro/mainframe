import { SettingsScreen } from '../../components/settings/SettingsScreen';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GallerySettings() {
  useForceColorScheme('light');

  if (!__DEV__) return null;

  return <SettingsScreen />;
}
