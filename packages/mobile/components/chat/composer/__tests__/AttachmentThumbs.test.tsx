import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { AttachmentThumbs } from '../AttachmentThumbs';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../../store/picture-uploads', () => ({ useDraftPictureUpload: () => undefined }));

const picture = (name: string) => ({ uri: `file:///${name}`, base64: 'YQ==', mediaType: 'image/png', name });

function Pictures() {
  const [images, setImages] = useState(['fern', 'basil', 'mint'].map(picture));
  const remove = (index: number) => setImages((now) => now.filter((_, i) => i !== index));
  return <AttachmentThumbs images={images} draftKey="chat-1" onPreview={vi.fn()} onRemove={remove} />;
}

const left = () => screen.queryAllByRole('button', { name: /^Remove/ }).map((x) => x.getAttribute('aria-label'));

it('removes one picture on a double tap, and another at once when a different X is tapped', () => {
  render(<Pictures />);
  const tap = (index: number, clientY: number) =>
    fireEvent.click(screen.getByTestId(`composer-thumbs-remove-${index}`), { clientX: 300, clientY });
  tap(0, 20);
  tap(0, 24);
  expect(left()).toEqual(['Remove basil', 'Remove mint']);
  tap(1, 66);
  expect(left()).toEqual(['Remove basil']);
});
