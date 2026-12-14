/**
 * The ONE contract for the daemon-derived data we ride on a message.
 *
 * The converter writes it under `metadata.custom.mainframe`; pure code reads it
 * with `messageMeta()` (`transcript-message.ts`), components with
 * `useMainframeMeta()` (`message-data.ts`), which returns a STABLE reference (the
 * stored object, or a frozen empty) so it never trips the store's getSnapshot loop.
 *
 * (`metadata.timing` stays a separate top-level field.)
 */
import type { CompactionMetadata, PromptRemedy, ProviderSwitchMarker, TurnItemMeta } from '@qlan-ro/mainframe-types';
import type { PartSources } from './transcript-presentation';
import type { CaptureRow } from './parse-captures';
import type { ReviewComment } from './parse-review-comment';

export interface MainframeMessageMeta {
  readonly partSources?: PartSources;
  /** A name for each assistant part by position (its item and block), unique and stable across copies of the message. */
  readonly partKeys?: readonly string[];
  /** The daemon's turn stamp of the message's first item (todo #467): its turn, part and role, and the turn's facts on its first item. */
  readonly turn?: TurnItemMeta;
  /** Each part's turn stamp, by position: the item it came from (an assistant message's parts come from several). */
  readonly partTurns?: readonly (TurnItemMeta | undefined)[];
  // assistant turn
  /** Set on an assistant `error` turn → AssistantMessage renders a styled error
   *  block instead of the plain text part (which is kept for a11y/fallback). */
  readonly errorText?: string;
  // user turn
  /** A steered message the agent has not picked up yet. */
  readonly queued?: boolean;
  /** Folded into the running turn (C9). */
  readonly steered?: boolean;
  readonly cleanText?: string;
  readonly command?: {
    readonly name: string;
    readonly userText?: string;
    readonly source?: 'commands' | (string & {});
  };
  /** Daemon attachment previews (name/kind/sizeBytes) — feeds the file-pill
   *  size subline AND the capture-chip image lookup (kind==='image' names
   *  align positionally with the message's image parts, by daemon construction). */
  readonly attachmentPreviews?: ReadonlyArray<{
    readonly id?: string;
    readonly name: string;
    readonly kind: 'image' | 'file';
    readonly sizeBytes?: number;
    readonly mediaType?: string;
  }>;
  /** Sandbox-capture rows parsed from the \0__MF_SANDBOX_CAPTURE__ block. */
  readonly captures?: ReadonlyArray<CaptureRow>;
  /** Diff-review comments parsed from the desktop "Diff of `file`" text shape. */
  readonly reviewComment?: ReviewComment;
  // optimistic pending (written by projectPendingMessage in project-messages.ts)
  readonly pending?: boolean;
  readonly clientId?: string;
  readonly error?: string;
  /** The action the failed send offers before retrying (Unarchive). */
  readonly remedy?: PromptRemedy;
  /** The failed send's prompt went out and no answer came back: it may be in the conversation already. */
  readonly deliveryUnknown?: boolean;
  /** The failed send's attachments went back into the composer — Retry is
   *  text-only, so it is hidden rather than silently dropping them. */
  readonly attachmentsRestored?: boolean;
  // system turn
  readonly isCompacted?: boolean;
  readonly compaction?: CompactionMetadata;
  readonly actionable?: boolean;
  /** A background reply's event line: what woke the agent. */
  readonly hiddenPromptEvent?: string;
  readonly providerSwitch?: ProviderSwitchMarker;
  readonly skillLoaded?: { readonly skillName: string; readonly path: string; readonly content: string };
}
