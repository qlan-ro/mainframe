import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { draftGeneration } from '@/features/sessions/new-thread/draft-generation';
import { NoteBox } from '@/features/shared/NoteBox';
import { mfToast } from '@/lib/toast';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { useDraftContent, type NewDraftItem } from './draft-content-store';
import { holdPick } from './open-picks';
import { useAddToDraft } from './use-add-to-draft';

/** The message a pick was made for. */
export interface PickTarget {
  thread: string | undefined;
  generation: string;
}
export const pickTarget = (thread: string | undefined): PickTarget => ({
  thread,
  generation: draftGeneration(thread ?? ''),
});

export interface Picked {
  item: NewDraftItem;
  /** Shown in the box: "#session-card", "Region 360 × 40". */
  place: string;
  /** Where it is in what was picked from, as parts of its width and height. */
  at: { x: number; y: number; w: number; h: number };
  target: PickTarget;
}

export const regionPlace = ({ w, h }: { w: number; h: number }) => `Region ${Math.round(w)} × ${Math.round(h)}`;

const percent = (part: number) => `${part * 100}%`;

/** Words that nobody discarded go into their message when the box goes: another tab, chat or worker, or a restart. */
function useKeptWords({ item, target }: Picked, note: string) {
  const finished = useRef(false);
  const settle = useEffectEvent(() => {
    const { thread, generation } = target;
    if (finished.current || !note.trim() || !thread || draftGeneration(thread) !== generation) return;
    finished.current = true;
    useDraftContent.getState().add(thread, [{ ...item, note }], true);
    mfToast.success('Your note is in the message');
  });
  useEffect(() => holdPick(() => settle()), []);
  return finished;
}

/** Marks what was picked, with the box for its note beside it. Stands in a positioned parent of the same size. */
export function PickedNote({ picked, close }: { picked: Picked; close: () => void }) {
  const { item, place, at, target } = picked;
  const thread = useActiveThreadId();
  const add = useAddToDraft();
  const [note, setNote] = useState('');
  const finished = useKeptWords(picked, note);
  const elsewhere = thread !== target.thread;
  const leave = useEffectEvent(close);
  useEffect(() => {
    if (elsewhere) leave();
  }, [elsewhere]);

  function attach() {
    if (target.generation !== draftGeneration(thread ?? '')) {
      mfToast.warning('This belongs to another session or folder', {
        description: 'Copy your note, then pick it again.',
      });
      return;
    }
    if (!add([{ ...item, note }], true)) return;
    finished.current = true;
    close();
  }
  function discard() {
    finished.current = true;
    close();
  }
  return (
    <Popover open>
      <span
        aria-hidden
        className="pointer-events-none absolute z-10 rounded-sm border-2 border-primary bg-primary/10"
        style={{ left: percent(at.x), top: percent(at.y), width: percent(at.w), height: percent(at.h) }}
      >
        <PopoverAnchor asChild>
          <span className="absolute inset-x-0 top-0" style={{ height: at.h > 0.6 ? 0 : '100%' }} />
        </PopoverAnchor>
      </span>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={8}
        aria-label={`Note on ${place}`}
        className="w-88 max-w-[calc(100vw-1rem)] p-0 ring-0"
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          discard();
        }}
      >
        <NoteBox testId="picked-note" place={place} note={note} setNote={setNote} add={attach} close={discard} />
      </PopoverContent>
    </Popover>
  );
}
