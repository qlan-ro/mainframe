import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { Alert } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import type { SelectedImage } from '../../Composer';

const picker = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true })),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}));
vi.mock('expo-image-picker', () => picker);
vi.mock('expo-file-system', () => ({ File: vi.fn() }));

import { useComposerImages } from '../useComposerImages';

const assets = (n: number) => Array.from({ length: n }, (_, i) => ({ uri: `file:///${i}.jpg`, base64: 'AAAA' }));
const alert = vi.spyOn(Alert, 'alert');

function useDraftImages() {
  const [images, setImages] = useState<SelectedImage[]>([]);
  return { images, ...useComposerImages('draft', images, setImages) };
}

beforeEach(() => alert.mockClear());

it('asks for the camera in Settings when it is not allowed', async () => {
  picker.requestCameraPermissionsAsync.mockResolvedValueOnce({ granted: false });
  const { result } = renderHook(useDraftImages);
  await act(() => result.current.openCamera());
  expect(alert).toHaveBeenCalledWith('Mainframe can’t use the camera', expect.any(String), expect.any(Array));
  expect(picker.launchCameraAsync).not.toHaveBeenCalled();
});

it('attaches up to the limit and says that the rest were left out', async () => {
  picker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: assets(3) });
  const { result } = renderHook(useDraftImages);
  await act(() => result.current.pickFromLibrary());
  expect(alert).not.toHaveBeenCalled();
  await act(() => result.current.pickFromLibrary());
  expect(result.current.images).toHaveLength(5);
  expect(alert).toHaveBeenCalledWith('A message takes up to 5 images', 'The rest were not attached.');
});

it('says when the photo library could not be opened', async () => {
  picker.launchImageLibraryAsync.mockRejectedValueOnce(new Error('No photo access'));
  const { result } = renderHook(useDraftImages);
  await act(() => result.current.pickFromLibrary());
  expect(alert).toHaveBeenCalledWith('Could not attach the image', 'No photo access');
});
