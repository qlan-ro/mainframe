import { KitContent } from '../../gallery/kit-content';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GalleryKitDark() {
  useForceColorScheme('dark');

  if (!__DEV__) return null;

  return <KitContent />;
}
