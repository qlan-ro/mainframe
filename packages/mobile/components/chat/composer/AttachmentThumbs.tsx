import { View, Image, Pressable, ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { X } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import type { SelectedImage } from '../Composer';

interface AttachmentThumbsProps {
  images: SelectedImage[];
  onPreview: (index: number) => void;
  onRemove: (index: number) => void;
  testID?: string;
}

/** Horizontal strip of image attachment thumbnails inside the composer card. */
export function AttachmentThumbs({ images, onPreview, onRemove, testID = 'composer-thumbs' }: AttachmentThumbsProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 2 }}
      testID={testID}
    >
      {images.map((img, idx) => (
        <View key={img.uri} style={{ position: 'relative' }}>
          <Pressable
            testID={`${testID}-item-${idx}`}
            accessibilityRole="button"
            accessibilityLabel={`Preview ${img.name}`}
            disabled={!img.mediaType.startsWith('image/')}
            onPress={() => onPreview(idx)}
          >
            {img.mediaType.startsWith('image/') && (
              <Image
                source={{ uri: img.uri }}
                style={{ width: 60, height: 60, borderRadius: 12, backgroundColor: t.chipBg }}
              />
            )}
            <Text
              testID={`${testID}-name-${idx}`}
              numberOfLines={2}
              style={{ width: 60, marginTop: 4, color: t.text3, fontSize: 12, fontWeight: '500' }}
            >
              {img.name}
            </Text>
          </Pressable>
          <RemoveImage testID={`${testID}-remove-${idx}`} name={img.name} onPress={() => onRemove(idx)} />
        </View>
      ))}
    </ScrollView>
  );
}

function RemoveImage({ name, testID, onPress }: { name: string; testID: string; onPress: () => void }) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`Remove ${name}`}
      hitSlop={12}
      onPress={onPress}
      style={{
        position: 'absolute',
        top: -6,
        right: -6,
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: t.raised,
        borderWidth: 0.5,
        borderColor: t.border,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <X color={t.text2} size={11} />
    </Pressable>
  );
}
