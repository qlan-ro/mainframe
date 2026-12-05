import { Redirect } from 'expo-router';

/** Kept so old deep links to the standalone settings route still resolve to the Settings tab. */
export default function SettingsRedirect() {
  return <Redirect href="/(tabs)/settings" />;
}
