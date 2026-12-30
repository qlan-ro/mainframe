import { useCallback, type SetStateAction } from 'react';
import { Alert, Linking } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import type { PasteEventPayload } from 'expo-paste-input';
import type { SelectedImage } from '../Composer';
import { forgetPicture } from '../../../store/picture-uploads';
import { imagesFromPaste } from './pasted-images';

export const MAX_IMAGES = 5;
const PICKER: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: true, quality: 0.8 };

const askForCamera = () =>
  Alert.alert('Mainframe can’t use the camera', 'Allow it in Settings to take a photo for a message.', [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open Settings', onPress: () => void Linking.openSettings().catch(() => undefined) },
  ]);

function selected({ assets }: ImagePicker.ImagePickerResult, prefix: string): SelectedImage[] {
  return (assets ?? []).flatMap(({ uri, base64, mimeType, fileName }, i) =>
    base64
      ? [{ uri, base64, mediaType: mimeType ?? 'image/jpeg', name: fileName ?? `${prefix}-${Date.now()}-${i}.jpg` }]
      : [],
  );
}

/** Attaches images to the draft, up to its limit. What can't be attached is said, never just dropped. */
export function useComposerImages(
  draftKey: string,
  images: readonly SelectedImage[],
  setImages: (action: SetStateAction<SelectedImage[]>) => void,
) {
  const count = images.length;
  const attach = useCallback(
    (found: SelectedImage[], offered: number) => {
      const room = Math.max(0, MAX_IMAGES - count);
      setImages((prev) => [...prev, ...found.slice(0, Math.max(0, MAX_IMAGES - prev.length))]);
      if (found.length > room) Alert.alert(`A message takes up to ${MAX_IMAGES} images`, 'The rest were not attached.');
      else if (found.length < offered) Alert.alert('Some images could not be attached');
    },
    [count, setImages],
  );

  const handlePaste = useCallback(
    async (payload: PasteEventPayload) => {
      if (payload.type === 'images') attach(await imagesFromPaste(payload), payload.uris.length);
    },
    [attach],
  );

  const pick = useCallback(
    async (launch: () => Promise<ImagePicker.ImagePickerResult>, prefix: string) => {
      try {
        const result = await launch();
        if (!result.canceled) attach(selected(result, prefix), result.assets.length);
      } catch (error) {
        console.warn('[composer] image picker failed:', error);
        Alert.alert('Could not attach the image', error instanceof Error ? error.message : undefined);
      }
    },
    [attach],
  );

  const pickFromLibrary = useCallback(
    () =>
      pick(
        () =>
          ImagePicker.launchImageLibraryAsync({
            ...PICKER,
            allowsMultipleSelection: true,
            selectionLimit: MAX_IMAGES,
          }),
        'image',
      ),
    [pick],
  );

  const openCamera = useCallback(async () => {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) return askForCamera();
    await pick(() => ImagePicker.launchCameraAsync(PICKER), 'photo');
  }, [pick]);

  const removeImage = useCallback(
    (idx: number) => {
      if (images[idx]) forgetPicture(draftKey, images[idx].uri);
      setImages((prev) => prev.filter((_, i) => i !== idx));
    },
    [draftKey, images, setImages],
  );

  return { handlePaste, pickFromLibrary, openCamera, removeImage };
}
