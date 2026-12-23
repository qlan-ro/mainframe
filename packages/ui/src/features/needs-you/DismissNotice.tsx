import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useCloudAccount } from '../cloud/account';
import { markNoticeRead } from '../cloud/notices';
import type { NoticeItem } from './notices';

export function DismissNotice({ item, name }: { item: NoticeItem; name: string }) {
  const profileId = useCloudAccount((s) => s.account?.profile.id);
  return (
    <Hint label="Dismiss">
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Dismiss ${name}`}
        data-testid={`needs-you-${item.kind}-${item.id}-dismiss`}
        onClick={() => profileId && markNoticeRead(profileId, item.notice)}
      >
        <X />
      </Button>
    </Hint>
  );
}
