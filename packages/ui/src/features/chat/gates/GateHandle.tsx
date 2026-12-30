import { ChevronUpIcon } from 'lucide-react';

/** The small bar of a phone sheet. It stays in reach while a long card scrolls. */
export function GateHandle({ onFold }: { onFold: () => void }) {
  return (
    <div className="sticky top-0 z-30 h-0">
      <button
        type="button"
        data-gate-handle
        data-testid="chat-gate-fold"
        aria-label="Put the request away to read the chat"
        onClick={onFold}
        className="absolute inset-x-1/4 top-0 flex touch-none justify-center pt-[9px]"
      >
        <span className="h-[5px] w-9 rounded-full bg-muted-foreground/60 ring-4 ring-card" />
      </button>
    </div>
  );
}

/** Lies over the one line a request was put away to: a tap anywhere on it brings the card back. */
export function GateLine({ label, onUnfold }: { label: string; onUnfold: () => void }) {
  return (
    <button
      type="button"
      data-gate-line
      data-testid="chat-gate-unfold"
      aria-label={label}
      aria-expanded={false}
      onClick={onUnfold}
      className="absolute inset-0 z-30 flex items-center justify-end rounded-[16px] pr-4 text-accent-ink"
    >
      <ChevronUpIcon className="size-5" />
    </button>
  );
}
