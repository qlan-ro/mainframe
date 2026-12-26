/** Names of files handed to the agent with its prompt. Names only: nothing is uploaded, and the icon follows the extension. */
import { FileText, Image as ImageIcon, Paperclip, X } from 'lucide-react';
import { onFirstClick } from '@/lib/first-click';
import { useState } from 'react';

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);

function isImageName(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase();
  return !!ext && IMAGE_EXTENSIONS.has(ext);
}

export interface AttachmentsFieldProps {
  value: string[];
  onChange: (next: string[]) => void;
  testId: string;
}

export function AttachmentsField({ value, onChange, testId }: AttachmentsFieldProps) {
  const [seq, setSeq] = useState(0);

  function add() {
    const n = seq + 1;
    setSeq(n);
    onChange([...value, `screenshot-${n}.png`]);
  }

  function remove(index: number) {
    onChange(value.filter((_, i) => i !== index));
  }

  return (
    <div data-testid={testId} className="flex flex-wrap items-center gap-[6px]">
      {value.map((name, i) => {
        const Icon = isImageName(name) ? ImageIcon : FileText;
        return (
          <span
            key={i}
            className="inline-flex h-[24px] items-center gap-1 rounded-full bg-muted pl-[9px] pr-1 text-xs font-medium text-foreground"
          >
            <Icon size={11} className="text-muted-foreground" aria-hidden />
            {name}
            <button
              type="button"
              data-testid={`${testId}-remove-${i}`}
              onClick={onFirstClick(() => remove(i))}
              aria-label={`Remove ${name}`}
              className="flex size-[14px] shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X size={7} aria-hidden />
            </button>
          </span>
        );
      })}
      <button
        type="button"
        data-testid={`${testId}-add`}
        onClick={add}
        className="inline-flex h-[24px] items-center gap-1 rounded-full border border-dashed border-input px-[10px] text-xs font-semibold text-accent-ink hover:bg-accent"
      >
        <Paperclip size={11} aria-hidden />
        Add image or file…
      </button>
    </div>
  );
}
