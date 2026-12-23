import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { useEffect, useState } from 'react';
import { Modal, View, Image, Pressable, Dimensions } from 'react-native';
import { X, ChevronLeft, ChevronRight, ImageOff } from 'lucide-react-native';
import { Text } from '../ui/text';
import { Spin } from '../ui/spin';
import { useToolImage } from '../../hooks/useToolImage';
import { useStatusBarOverride } from '../../store/status-bar';

interface ImageItem {
  mediaType: string;
  data: string;
  /** A deferred tool-result image: empty `data` and the daemon-relative reference to fetch it from. */
  uri?: string;
}

/** The current image at full size; a deferred one is fetched when the gallery reaches it. */
function LightboxPicture({ image, width, height }: { image: ImageItem; width: number; height: number }) {
  const view = useToolImage(image);
  if (view.status === 'ready') {
    return (
      <Image
        accessible
        accessibilityRole="image"
        accessibilityLabel="Image"
        source={{ uri: view.src }}
        style={{ width, height }}
        resizeMode="contain"
      />
    );
  }
  if (view.status === 'loading') {
    return (
      <View style={{ width, height, justifyContent: 'center', alignItems: 'center' }}>
        <Spin color={MV_LIGHT.onAccent} size={28} testID="mf-lightbox-loading" />
      </View>
    );
  }
  return (
    <Pressable
      testID="mf-lightbox-retry"
      accessibilityRole="button"
      accessibilityLabel="Retry image"
      onPress={view.retry}
      style={{ width, height, justifyContent: 'center', alignItems: 'center', gap: 12 }}
    >
      <ImageOff color={MV_DARK.text3} size={36} />
      <Text style={{ color: MV_DARK.text3, fontSize: 14 }}>Image unavailable. Tap to retry</Text>
    </Pressable>
  );
}

interface ImageLightboxProps {
  images: ImageItem[];
  initialIndex: number;
  visible: boolean;
  onClose: () => void;
}

export function ImageLightbox({ images, initialIndex, visible, onClose }: ImageLightboxProps) {
  const [index, setIndex] = useState(initialIndex);
  const [presented, setPresented] = useState(false);
  const { width, height } = Dimensions.get('window');
  // iOS gives a full-screen modal the status bar, but keeps the style it captured until JS changes it after onShow.
  useStatusBarOverride(visible && presented ? 'light-content' : null);

  // Callers that keep the lightbox mounted across opens would otherwise reuse the
  // index from the previous open, showing the wrong image.
  useEffect(() => {
    if (visible) setIndex(initialIndex);
    else setPresented(false);
  }, [visible, initialIndex]);

  const image = images[index];
  if (!image) return null;

  const hasPrev = index > 0;
  const hasNext = index < images.length - 1;

  return (
    <Modal
      visible={visible}
      presentationStyle="fullScreen"
      animationType="fade"
      onShow={() => setPresented(true)}
      onRequestClose={onClose}
    >
      <View
        testID="mf-lightbox"
        style={{ flex: 1, backgroundColor: MV_DARK.windowBg, justifyContent: 'center', alignItems: 'center' }}
      >
        {/* Close button */}
        <Pressable
          testID="mf-lightbox-close"
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={{ position: 'absolute', top: 60, right: 20, zIndex: 10, padding: 8 }}
          hitSlop={16}
        >
          <X color={MV_LIGHT.onAccent} size={24} />
        </Pressable>

        {/* Image */}
        <LightboxPicture image={image} width={width * 0.9} height={height * 0.7} />

        {/* Navigation arrows */}
        {images.length > 1 && (
          <>
            {hasPrev && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous image"
                onPress={() => setIndex(index - 1)}
                style={{ position: 'absolute', left: 12, padding: 12 }}
                hitSlop={16}
              >
                <ChevronLeft color={MV_LIGHT.onAccent} size={32} />
              </Pressable>
            )}
            {hasNext && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next image"
                onPress={() => setIndex(index + 1)}
                style={{ position: 'absolute', right: 12, padding: 12 }}
                hitSlop={16}
              >
                <ChevronRight color={MV_LIGHT.onAccent} size={32} />
              </Pressable>
            )}
            <Text style={{ color: MV_DARK.text3, fontSize: 14, marginTop: 16 }}>
              {index + 1} / {images.length}
            </Text>
          </>
        )}
      </View>
    </Modal>
  );
}
