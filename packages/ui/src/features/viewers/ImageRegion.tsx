import { useState } from 'react';
import { PickedNote, regionPlace, type Picked } from '@/features/chat/composer/draft-content/PickedNote';
import { DragArea, type Area, type Take } from '@/features/workspace-tab/DragArea';
import type { PointMode } from '@/features/workspace-tab/use-pointing';
import { mfToast } from '@/lib/toast';

function crop(image: HTMLImageElement, area: Area) {
  const canvas = document.createElement('canvas');
  const sx = image.naturalWidth / image.clientWidth,
    sy = image.naturalHeight / image.clientHeight;
  canvas.width = Math.round(area.width * sx);
  canvas.height = Math.round(area.height * sy);
  const context = canvas.getContext('2d');
  if (!context || !canvas.width || !canvas.height) throw new Error();
  context.drawImage(
    image,
    area.left * sx,
    area.top * sy,
    canvas.width,
    canvas.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  const imageDataUrl = canvas.toDataURL();
  if (!imageDataUrl.startsWith('data:image/')) throw new Error();
  return { imageDataUrl, region: { w: canvas.width, h: canvas.height } };
}

/** Comment: a press takes the whole picture, a drag a part. Capture: a drag takes a part. Both ask for a note. */
export function ImageRegion({ mode, close }: { mode: PointMode; close: () => void }) {
  const [picked, setPicked] = useState<Picked>();

  const take: Take = (target, cover, part) => {
    const img = cover.parentElement?.querySelector('img');
    if (!img || picked) return;
    const [width, height] = [img.clientWidth, img.clientHeight];
    const area = part ?? { left: 0, top: 0, width, height };
    try {
      const image = crop(img, area);
      setPicked({
        target,
        item: { kind: 'capture', type: 'screenshot', ...image, note: '' },
        place: part ? regionPlace(image.region) : 'Whole picture',
        at: { x: area.left / width, y: area.top / height, w: area.width / width, h: area.height / height },
      });
    } catch {
      mfToast.error('Couldn’t copy this region', { description: 'Try a smaller selection.' });
    }
  };

  return (
    <>
      <DragArea
        testId="image-select"
        label={
          mode === 'comment'
            ? 'Press for the whole picture, or drag over a part'
            : 'Drag over a part, or press Enter for the whole picture'
        }
        take={take}
        pressTakes={mode === 'comment'}
        resting={!!picked}
      />
      {picked && <PickedNote picked={picked} close={close} />}
    </>
  );
}
