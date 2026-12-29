import { View, Image, Pressable } from 'react-native';
import { X } from 'lucide-react-native';
import { FadingName } from '../../ui/fading-name';
import { useTrayTheme } from '../activity/ComposerTray';
import type { SelectedImage } from '../Composer';
import { BOX_INSET } from './BoxLine';

interface AttachmentThumbsProps {
  images: SelectedImage[];
  onPreview: (index: number) => void;
  onRemove: (index: number) => void;
  testID?: string;
}

/** The pictures of the message, each with its full name beside it. */
export function AttachmentThumbs({ images, onPreview, onRemove, testID = 'composer-thumbs' }: AttachmentThumbsProps) {
  const t = useTrayTheme();
  return (
    <View testID={testID} style={{ paddingLeft: BOX_INSET, paddingRight: BOX_INSET - 17, paddingTop: 2 }}>
      {images.map((img, idx) => (
        <View key={img.uri} className="min-h-11 flex-row items-center">
          <Pressable
            testID={`${testID}-item-${idx}`}
            accessibilityRole="button"
            accessibilityLabel={`Preview ${img.name}`}
            disabled={!img.mediaType.startsWith('image/')}
            onPress={() => onPreview(idx)}
            className="min-h-11 min-w-0 shrink flex-row items-center gap-2.5"
          >
            {img.mediaType.startsWith('image/') && (
              <Image source={{ uri: img.uri }} className="size-9 rounded-[8px] bg-mv-chip-bg" />
            )}
            <FadingName surface="card" testID={`${testID}-name-${idx}`} style={{ color: t.text2, fontSize: 14 }}>
              {img.name}
            </FadingName>
          </Pressable>
          <Pressable
            testID={`${testID}-remove-${idx}`}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${img.name}`}
            onPress={() => onRemove(idx)}
            className="size-11 items-center justify-center"
          >
            <X size={16} color={t.text3} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}
