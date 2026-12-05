import { SettingsScreen } from '../../components/settings/SettingsScreen';
import { useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/** Settings screen with the real Servers group, seeded with all four statuses. */
export default function GalleryDaemonSettings() {
  useForceColorScheme('light');
  useSeedServers();

  if (!__DEV__) return null;

  return <SettingsScreen />;
}
