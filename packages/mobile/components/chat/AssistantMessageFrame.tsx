import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { ImageLightbox } from './ImageLightbox';
import { CopyButton } from './CopyButton';
import { ForkButton } from './ForkButton';
import { contentToPlainText } from '../../lib/message-text';
import { isTurnSettled } from '../../lib/turn-settled';
import { FindBlockSlot } from './FindBlockSlot';
import { useFindTarget } from './FindTarget';

export type ImageBlock = Extract<DisplayContent, { type: 'image' }>;

/** One drawn piece of a turn: a transcript block (Detailed) or a step row (Compact). */
export interface FrameSlot {
  key: string | number;
  /** Whether the piece shows the transcript item `itemId` — what a find hit tints and scrolls to. */
  holds: (itemId: string) => boolean;
  node: ReactNode;
}

interface FrameProps {
  /** The turn's blocks: its images feed the lightbox, its prose the Copy action. */
  content: DisplayContent[];
  /** Overrides the copied text, for a view that draws only part of the turn. */
  copyText?: string;
  /** Set when this turn can be forked; resolves once the fork finished. */
  onFork?: () => Promise<void>;
  /** The turn the chat is still running: its actions wait until it settles. */
  live?: boolean;
  slots: (view: { images: ImageBlock[]; openLightbox: (index: number) => void }) => FrameSlot[];
}

/**
 * The assistant turn's shell, shared by both transcript modes: the find-hit tint and locate hook for the
 * piece that shows the hit, the image lightbox, and the Copy and Fork actions.
 */
export function AssistantMessageFrame({ content, copyText, onFork, live = false, slots }: FrameProps) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const plainText = useMemo(() => copyText ?? contentToPlainText(content), [copyText, content]);
  const settled = isTurnSettled(content, live);
  const images = useMemo(() => content.filter((c): c is ImageBlock => c.type === 'image'), [content]);
  const pieces = slots({ images, openLightbox: setLightboxIndex });

  // A find hit is an item, and a turn can hold hundreds of them: tint the piece that shows it, and while
  // the list scrolls to it, report where that piece sits so the list centres the piece, not the turn.
  const target = useFindTarget();
  const highlightAt = target?.highlightItemId ? pieces.findIndex((piece) => piece.holds(target.highlightItemId!)) : -1;
  const locateAt = target?.locating ? pieces.findIndex((piece) => piece.holds(target.locating!.itemId)) : -1;
  const rowRef = useRef<View>(null);
  const blockRef = useRef<View>(null);
  const locate = useCallback(() => {
    if (rowRef.current && blockRef.current) target?.onLocated(rowRef.current, blockRef.current);
  }, [target]);
  const locatingSeq = target?.locating?.seq;
  useEffect(() => {
    if (locateAt >= 0) locate();
  }, [locateAt, locatingSeq, locate]);

  return (
    <View
      ref={rowRef}
      onLayout={locateAt >= 0 ? locate : undefined}
      collapsable={locateAt >= 0 ? false : undefined}
      className="gap-2.5"
    >
      {pieces.map((piece, i) => (
        <FindBlockSlot
          key={piece.key}
          ref={i === locateAt ? blockRef : undefined}
          highlighted={i === highlightAt}
          onLayout={i === locateAt ? locate : undefined}
        >
          {piece.node}
        </FindBlockSlot>
      ))}
      {settled && (plainText.length > 0 || onFork) && (
        <View className="flex-row items-center gap-4 px-4">
          {plainText.length > 0 && <CopyButton text={plainText} testID="assistant-message-copy" />}
          {onFork && <ForkButton onFork={onFork} />}
        </View>
      )}
      {lightboxIndex !== null && (
        <ImageLightbox images={images} initialIndex={lightboxIndex} visible onClose={() => setLightboxIndex(null)} />
      )}
    </View>
  );
}
