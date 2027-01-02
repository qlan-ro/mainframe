import { View, Image, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { X } from 'lucide-react-native';
import { FadingName } from '../../ui/fading-name';
import { useTrayTheme } from '../activity/ComposerTray';
import { useDraftPictureUpload } from '../../../store/picture-uploads';
import type { SelectedImage } from '../Composer';
import { useFirstTap } from '../../../hooks/useFirstTap';
import { BOX_INSET } from './BoxLine';

interface AttachmentThumbsProps {
  images: SelectedImage[];
  /** The draft the pictures belong to: a chat's go to the computer as they are added. */
  draftKey: string;
  onPreview: (index: number) => void;
  onRemove: (index: number) => void;
  testID?: string;
}

const useUploadWord = (draftKey: string, uri: string) => {
  const upload = useDraftPictureUpload(draftKey, uri);
  if (!upload) return undefined;
  if (upload.state === 'sending') return `${Math.floor(upload.part * 100)}%`;
  return { waiting: 'Waiting', ready: 'Ready', failed: 'Goes with the message' }[upload.state];
};

/** The pictures of the message, each with its full name beside it and how far it is under that. */
export function AttachmentThumbs({
  images,
  draftKey,
  onPreview,
  onRemove,
  testID = 'composer-thumbs',
}: AttachmentThumbsProps) {
  const firstTap = useFirstTap();
  return (
    <View testID={testID} style={{ paddingLeft: BOX_INSET, paddingRight: BOX_INSET - 17, paddingTop: 2 }}>
      {images.map((img, idx) => (
        <PictureRow key={img.uri} {...{ img, idx, draftKey, testID, onPreview, onRemove, firstTap }} />
      ))}
    </View>
  );
}

type RowProps = Required<Omit<AttachmentThumbsProps, 'images'>> & {
  img: SelectedImage;
  idx: number;
  firstTap: ReturnType<typeof useFirstTap>;
};

function PictureRow({ img, idx, draftKey, testID, onPreview, onRemove, firstTap }: RowProps) {
  const t = useTrayTheme();
  const word = useUploadWord(draftKey, img.uri);
  return (
    <View className="min-h-11 flex-row items-center">
      <Pressable
        testID={`${testID}-item-${idx}`}
        accessibilityRole="button"
        accessibilityLabel={`Preview ${img.name}`}
        accessibilityValue={word ? { text: word } : undefined}
        disabled={!img.mediaType.startsWith('image/')}
        onPress={() => onPreview(idx)}
        className="min-h-11 min-w-0 shrink flex-row items-center gap-2.5"
      >
        {img.mediaType.startsWith('image/') && (
          <Image source={{ uri: img.uri }} className="size-9 rounded-[8px] bg-mv-chip-bg" />
        )}
        <View className="min-w-0 shrink">
          <FadingName surface="card" testID={`${testID}-name-${idx}`} style={{ color: t.text2, fontSize: 14 }}>
            {img.name}
          </FadingName>
          {word && <Text className="text-[12px] text-mv-text-3">{word}</Text>}
        </View>
      </Pressable>
      <Pressable
        testID={`${testID}-remove-${idx}`}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${img.name}`}
        onPress={firstTap(() => onRemove(idx))}
        className="size-11 items-center justify-center"
      >
        <X size={16} color={t.text3} />
      </Pressable>
    </View>
  );
}
