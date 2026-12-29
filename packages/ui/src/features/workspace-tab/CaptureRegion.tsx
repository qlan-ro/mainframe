import { useRef, useState, type RefObject } from 'react';
import { PickedNote, regionPlace, type Picked } from '@/features/chat/composer/draft-content/PickedNote';
import { mfToast } from '@/lib/toast';
import { DragArea, type Take } from './DragArea';
import { paintRegion } from './paint-region';

/** Over a tab's content: a picture of a dragged part, or of all of it with Enter, then the box for its note. */
export function CaptureRegion({ content, close }: { content: RefObject<HTMLElement | null>; close: () => void }) {
  const [picked, setPicked] = useState<Picked>();
  const busy = useRef(false);

  const take: Take = async (target, cover, part) => {
    const node = content.current;
    if (!node || busy.current || picked) return;
    busy.current = true;
    const { width, height } = node.getBoundingClientRect();
    const region = part ?? { left: 0, top: 0, width, height };
    const size = { w: Math.round(region.width), h: Math.round(region.height) };
    try {
      const imageDataUrl = await paintRegion(node, region, cover);
      setPicked({
        target,
        item: { kind: 'capture', type: 'screenshot', imageDataUrl, region: size, note: '' },
        place: part ? regionPlace(size) : 'Everything on screen',
        at: { x: region.left / width, y: region.top / height, w: region.width / width, h: region.height / height },
      });
    } catch (error) {
      console.warn('[workspace-tab] capture failed', error);
      mfToast.error('Couldn’t take the picture', { description: 'Try a smaller part.' });
      close();
    }
    busy.current = false;
  };

  return (
    <>
      <DragArea
        testId="capture-region"
        label="Drag over a part, or press Enter for everything on screen"
        take={take}
        resting={!!picked}
      />
      {picked && <PickedNote picked={picked} close={close} />}
    </>
  );
}
