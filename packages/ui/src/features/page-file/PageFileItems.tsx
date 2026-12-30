import { Copy, Download } from 'lucide-react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { copyAsFile, saveToDownloads, type PageFile } from './take-out';

interface Props {
  /** Without it the items are greyed. */
  page?: PageFile;
  /** Why there is no file to take out. */
  reason?: string;
  testId: string;
  icons?: boolean;
}

export function PageFileItems({ page, reason, testId, icons = false }: Props) {
  const disabledReason = page ? undefined : reason;
  return (
    <>
      {isMacPlatform() && (
        <DropdownMenuItem
          data-testid={`${testId}-copy`}
          disabledReason={disabledReason}
          onSelect={() => page && void copyAsFile(page)}
        >
          {icons && <Copy />}
          Copy file
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        data-testid={testId}
        disabledReason={disabledReason}
        onSelect={() => page && void saveToDownloads(page)}
      >
        {icons && <Download />}
        Save to Downloads
      </DropdownMenuItem>
    </>
  );
}
