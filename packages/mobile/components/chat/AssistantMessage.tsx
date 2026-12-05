import { useMemo } from 'react';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { contentKeys } from '../../lib/acp/segment-activity';
import { blockHoldsItem } from '../../lib/find-target';
import { AssistantContentBlock } from './AssistantContentBlock';
import { AssistantMessageFrame } from './AssistantMessageFrame';

interface AssistantMessageProps {
  content: DisplayContent[];
  adapterId?: string;
  /** Set when this turn can be forked; resolves once the fork finished. */
  onFork?: () => Promise<void>;
  /** The turn the chat is still running: Copy and Fork wait until it settles. */
  live?: boolean;
}

/** The Detailed transcript's turn: every block as its own card or paragraph. */
export function AssistantMessage({ content, adapterId, onFork, live }: AssistantMessageProps) {
  const keys = useMemo(() => contentKeys(content), [content]);
  return (
    <AssistantMessageFrame
      content={content}
      onFork={onFork}
      live={live}
      slots={({ images, openLightbox }) =>
        content.map((block, i) => ({
          key: keys[i]!,
          holds: (itemId) => blockHoldsItem(block, itemId),
          node: (
            <AssistantContentBlock block={block} adapterId={adapterId} images={images} openLightbox={openLightbox} />
          ),
        }))
      }
    />
  );
}
