import { useCallback } from 'react';
import { ChevronDown } from 'lucide-react';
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
  current: number;
  draft: string;
  disabled: boolean;
  edit: () => void;
  open: (version: number) => void;
  compare: () => void;
}

function Versions({ api, id, current, open }: Props) {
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
  return read.value.map(({ version, note }) => (
    <DropdownMenuItem
      key={version}
      disabled={current === version}
      data-testid={'artifact-version-' + version}
      onSelect={() => open(version)}
    >
      v{version}
      <span title={note} className="truncate max-w-56 text-muted-foreground">
        {note}
      </span>
    </DropdownMenuItem>
  ));
}

export function VersionMenu(props: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="xs" data-testid="artifact-versions" aria-label="Choose version">
          v{props.current}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72 max-w-[calc(100vw-1rem)]">
        <DropdownMenuItem data-testid="artifact-edit" disabled={props.disabled} onSelect={props.edit}>
          {props.draft}
        </DropdownMenuItem>
        <Versions {...props} />
        <DropdownMenuItem data-testid="artifact-compare" onSelect={props.compare}>
          Compare versions…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
