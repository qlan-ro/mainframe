import { createPortal } from 'react-dom';
import { PickedNote, type Picked } from '@/features/chat/composer/draft-content/PickedNote';

export interface PickOnPage extends Picked {
  /** The page as it was. It stands in for the native view, which would cover the box. */
  still?: string;
}

/** Over the page: what was picked and the box for its note. The marker hides the native view meanwhile. */
export function PagePick({ page, picked, close }: { page: HTMLElement; picked: PickOnPage; close: () => void }) {
  return createPortal(
    <div data-preview-overlay className="absolute inset-0 overflow-hidden">
      {picked.still && <img src={picked.still} alt="" className="size-full" />}
      <PickedNote picked={picked} close={close} />
    </div>,
    page,
  );
}
