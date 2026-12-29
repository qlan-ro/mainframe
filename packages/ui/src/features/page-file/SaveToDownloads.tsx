import type { ReactNode } from 'react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { saveToDownloads, type SavedPage } from './save-to-downloads';

interface Props {
  /** Without it the item is greyed. */
  page?: SavedPage;
  /** Why there is nothing to save. */
  reason?: string;
  testId: string;
  icon?: ReactNode;
}

export function SaveToDownloads({ page, reason, testId, icon }: Props) {
  return (
    <DropdownMenuItem
      data-testid={testId}
      disabledReason={page ? undefined : reason}
      onSelect={() => page && void saveToDownloads(page)}
    >
      {icon}
      Save to Downloads
    </DropdownMenuItem>
  );
}
