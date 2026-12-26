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
} from '@/components/ui/dropdown-menu';
import { useRead } from './requests';

interface Props {
  id: string;
  api: CloudArtifactsApi;
  current?: number;
  members?: CloudMember[];
  updatedAt?: string;
  draft: string;
  disabled: boolean;
  edit?: () => void;
  open: (version: number) => void;
  compare: () => void;
}

function Versions({ api, id, current, open, members = [] }: Props) {
  const now = useNow();
  const read = useRead(useCallback(() => api.history(id), [api, id]));
  if (!read.value)
    return (
      <DropdownMenuItem
        data-testid="versions-retry"
        disabled={!read.error}
        onSelect={(event) => {
          event.preventDefault();
          read.retry();
        }}
      >
        {read.error ? 'Couldn’t load versions. Retry' : 'Loading versions…'}
      </DropdownMenuItem>
    );
  return read.value.map(({ version, note, authorId, createdAt }) => (
    <DropdownMenuItem
      key={version}
      disabled={current === version}
      data-testid={'artifact-version-' + version}
      onSelect={() => open(version)}
    >
      v{version}
      <FadeLabel className="flex-1 text-muted-foreground">
        {memberName(members, authorId)}, {formatCompactTime(Date.parse(createdAt), now)}
        {note && ' · ' + note}
      </FadeLabel>
      {current === version && <Check aria-label="Current version" />}
    </DropdownMenuItem>
  ));
}

export function VersionMenu(props: Props) {
  const now = useNow();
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
          onSelect={props.edit}
        >
          <Lock aria-hidden />
          {props.draft}
          {props.updatedAt && (
            <FadeLabel className="text-muted-foreground">
              Only you · {formatCompactTime(Date.parse(props.updatedAt), now)}
            </FadeLabel>
          )}
        </DropdownMenuItem>
        <Versions {...props} />
        <DropdownMenuItem data-testid="artifact-compare" onSelect={props.compare}>
          Compare versions…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
