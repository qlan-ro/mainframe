import { KitContent } from '../../gallery/kit-content';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GalleryKit() {
  useForceColorScheme('light');

  if (!__DEV__) return null;

  return <KitContent />;
}
