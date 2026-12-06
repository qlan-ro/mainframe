import { useCallback, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import type { PasteEventPayload } from 'expo-paste-input';
import type { SelectedImage } from '../Composer';
import { imagesFromPaste } from './pasted-images';

const MAX_IMAGES = 5;

export function useComposerImages() {
  const [images, setImages] = useState<SelectedImage[]>([]);
  const handlePaste = useCallback(async (payload: PasteEventPayload) => {
    const pasted = await imagesFromPaste(payload);
    if (pasted.length > 0) setImages((prev) => [...prev, ...pasted.slice(0, Math.max(0, MAX_IMAGES - prev.length))]);
  }, []);

  const pickFromLibrary = useCallback(async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      base64: true,
      quality: 0.8,
      selectionLimit: MAX_IMAGES,
    });
    if (result.canceled) return;
    const picked: SelectedImage[] = result.assets
      .filter((a) => a.base64)
      .map((a) => ({
        uri: a.uri,
        base64: a.base64!,
        mediaType: a.mimeType ?? 'image/jpeg',
        name: a.fileName ?? `image-${Date.now()}.jpg`,
      }));
    setImages((prev) => [...prev, ...picked.slice(0, Math.max(0, MAX_IMAGES - prev.length))]);
  }, []);

  const openCamera = useCallback(async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePicker.launchCameraAsync({ base64: true, quality: 0.8 });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset?.base64) return;
    setImages((prev) =>
      prev.length >= MAX_IMAGES
        ? prev
        : [
            ...prev,
            {
              uri: asset.uri,
              base64: asset.base64!,
              mediaType: asset.mimeType ?? 'image/jpeg',
              name: asset.fileName ?? `photo-${Date.now()}.jpg`,
            },
          ],
    );
  }, []);

  const removeImage = useCallback((idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  return { images, setImages, handlePaste, pickFromLibrary, openCamera, removeImage };
}
