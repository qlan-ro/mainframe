import { useState } from 'react';
import { DownloadIcon } from 'lucide-react';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import type { ContextMenuItem } from '@/components/ui/context-menu';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { downloadMarkdown } from '@/features/chat/messages/transcript-markdown';

export function ConversationExportButton({
  menuItem: MenuItem = DropdownMenuItem,
  label,
  testId,
  load,
  name,
}: {
  /** The item of the menu it stands in. */
  menuItem?: typeof ContextMenuItem | typeof DropdownMenuItem;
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
    <MenuItem
      data-testid={testId}
      disabled={busy}
      onSelect={(event) => {
        event.preventDefault();
        void run();
      }}
    >
      <DownloadIcon />
      {label}
    </MenuItem>
  );
}
