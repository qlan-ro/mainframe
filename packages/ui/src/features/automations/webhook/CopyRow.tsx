/** CopyRow — a named value with a Copy button. */
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';

interface CopyRowProps {
  /** Sentence case, as shown before the value: "Address". */
  name: string;
  value: string;
  testId: string;
}

export function CopyRow({ name, value, testId }: CopyRowProps) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      mfToast.success(`${name} copied`);
    } catch {
      // Without the reason: a value may be a secret, and must reach no message.
      mfToast.error(`Could not copy the ${name.toLowerCase()}`);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <span className="w-[52px] shrink-0 text-xs font-medium text-muted-foreground">{name}</span>
      <code data-testid={testId} className="min-w-0 flex-1 font-mono text-xs break-all text-foreground select-all">
        {value}
      </code>
      <Button
        size="xs"
        variant="outline"
        data-testid={`${testId}-copy`}
        aria-label={`Copy ${name.toLowerCase()}`}
        onClick={() => void copy()}
      >
        <Copy aria-hidden />
        Copy
      </Button>
    </div>
  );
}
