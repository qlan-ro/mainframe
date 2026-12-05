import { useState } from 'react';
import { View, Image, Pressable } from 'react-native';
import { ImageOff } from 'lucide-react-native';
import type { ToolResultImage } from '@qlan-ro/mainframe-types';
import { Spin } from '../../ui/spin';
import { Text } from '../../ui/text';
import { useToolImage } from '../../../hooks/useToolImage';
import { ImageLightbox } from '../ImageLightbox';
import { useToolTheme } from './shared';

const THUMB = 72;

function Thumb({ image, onOpen }: { image: ToolResultImage; onOpen: () => void }) {
  const t = useToolTheme();
  const view = useToolImage(image);
  const box = {
    width: THUMB,
    height: THUMB,
    borderRadius: 8,
    overflow: 'hidden' as const,
    backgroundColor: t.chipBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  if (view.status === 'ready') {
    return (
      <Pressable testID="mf-tool-image" accessibilityLabel="Open image" onPress={onOpen} style={box}>
        <Image source={{ uri: view.src }} style={{ width: THUMB, height: THUMB }} resizeMode="cover" />
      </Pressable>
    );
  }
  if (view.status === 'loading') {
    return (
      <View testID="mf-tool-image-loading" accessibilityLabel="Loading image" style={box}>
        <Spin size={16} testID="mf-tool-image-spin" />
      </View>
    );
  }
  return (
    <Pressable testID="mf-tool-image-retry" accessibilityLabel="Retry image" onPress={view.retry} style={box}>
      <ImageOff color={t.red} size={16} />
      <Text style={{ color: t.text3, fontSize: 10, marginTop: 2 }}>Tap to retry</Text>
    </Pressable>
  );
}

/**
 * The images a tool result carries (a `Read` of a PNG, a screenshot tool).
 * Inline pixels show at once; a deferred image (`lazyToolImages`) shows a
 * placeholder while its pixels are fetched, and a tap retries a failed fetch.
 * Tapping a loaded thumbnail opens the gallery at the original pixels.
 */
export function ToolResultImages({ images }: { images: ToolResultImage[] | undefined }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (!images || images.length === 0) return null;
  return (
    <View testID="mf-tool-result-images" className="flex-row flex-wrap gap-2 pt-2">
      {images.map((image, index) => (
        <Thumb key={`${index}:${image.uri ?? ''}`} image={image} onOpen={() => setOpenIndex(index)} />
      ))}
      {openIndex !== null ? (
        <ImageLightbox images={images} initialIndex={openIndex} visible onClose={() => setOpenIndex(null)} />
      ) : null}
    </View>
  );
}
