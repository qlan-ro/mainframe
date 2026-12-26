import { useState } from 'react';
import { DownloadIcon } from 'lucide-react';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { downloadMarkdown } from '@/features/chat/messages/transcript-markdown';

export function ConversationExportButton({
  label,
  testId,
  load,
  name,
}: {
  label: string;
  testId: string;
  load: () => Promise<string>;
  name: string;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await downloadMarkdown(await load(), name);
    } catch (error) {
      mfToast.error('Could not export the transcript', { description: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <DropdownMenuItem
      data-testid={testId}
      disabled={busy}
      onSelect={(event) => {
        event.preventDefault();
        void run();
      }}
    >
      <DownloadIcon />
      {label}
    </DropdownMenuItem>
  );
}
