import { MenuStateRow } from '@/features/shared/MenuStateRow';
import { useCallback } from 'react';
import { useNow } from '@/lib/use-now';
import { FadeLabel } from '@/components/ui/fade-label';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { formatCompactTime } from '../sessions/compact-time';
import { memberName } from './members';
import { Check, Lock, ChevronDown } from 'lucide-react';
import type { CloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { useRead } from './requests';

interface Props {
  id: string;
  api: CloudArtifactsApi;
  /** The open version. Absent while the draft is open. */
  current?: number;
  members?: CloudMember[];
  updatedAt?: string;
  draft: string;
  disabled?: boolean;
  edit?: () => void;
  open: (version: number) => void;
  compare: () => void;
}

const OPEN = 'bg-sidebar-accent';

function changed(time: string) {
  return time === 'now' ? 'changed just now' : `changed ${time} ago`;
}

function Versions({ api, id, current, open, members = [] }: Props) {
  const now = useNow();
  const read = useRead(useCallback(() => api.history(id), [api, id]));
  const retry = { onRetry: read.retry, testId: 'versions-retry' };
  if (!read.value)
    return read.error ? (
      <MenuStateRow state="failed" message="Couldn’t load the versions" reason={read.error} {...retry} />
    ) : (
      <MenuStateRow state="loading" message="Loading the versions…" {...retry} />
    );
  return read.value.map(({ version, note, authorId, createdAt }) => (
    <DropdownMenuItem
      key={version}
      className={current === version ? OPEN : undefined}
      data-testid={'artifact-version-' + version}
      onSelect={() => {
        if (current !== version) open(version);
      }}
    >
      v{version}
      <FadeLabel className="flex-1 text-muted-foreground">
        {memberName(members, authorId)}, {formatCompactTime(Date.parse(createdAt), now)}
        {note && ' · ' + note}
      </FadeLabel>
      {current === version && <Check aria-label="Open now" />}
    </DropdownMenuItem>
  ));
}

export function VersionMenu(props: Props) {
  const now = useNow();
  const draftOpen = props.current === undefined;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="xs" data-testid="artifact-versions" aria-label="Choose version">
          {props.current ? 'v' + props.current : 'Your draft'}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-80 max-w-[calc(100vw-1rem)]">
        <DropdownMenuItem
          aria-label={props.draft}
          data-testid="artifact-edit"
          disabled={props.disabled}
          className={draftOpen ? OPEN : undefined}
          onSelect={props.edit}
        >
          <Lock aria-hidden />
          {props.draft}
          {props.updatedAt && (
            <FadeLabel className="flex-1 text-muted-foreground">
              Only you · {changed(formatCompactTime(Date.parse(props.updatedAt), now))}
            </FadeLabel>
          )}
          {draftOpen && <Check aria-label="Open now" />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <Versions {...props} />
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="artifact-compare" onSelect={props.compare}>
          Compare versions…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
