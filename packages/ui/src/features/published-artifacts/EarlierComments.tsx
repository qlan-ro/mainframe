import type { CloudArtifactSnapshot } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';

interface Props {
  versions: CloudArtifactSnapshot['earlierComments'];
  onOpen: (version: number) => void;
}

const comments = (count: number) => `${count} comment${count === 1 ? '' : 's'}`;

/** Comments stay with the version they were made on, so the ones on earlier versions are opened from here. */
export function EarlierComments({ versions = [], onOpen }: Props) {
  if (!versions.length) return null;
  const total = versions.reduce((sum, { count }) => sum + count, 0);
  return (
    <section aria-label="Comments on earlier versions" className="flex flex-wrap items-center gap-2">
      <p className="text-muted-foreground">{comments(total)} on earlier versions</p>
      {versions.map(({ version, count }) => (
        <Button
          key={version}
          size="xs"
          variant="outline"
          data-testid={`published-earlier-comments-${version}`}
          aria-label={`Open v${version}, ${comments(count)}`}
          onClick={() => onOpen(version)}
        >
          v{version} · {count}
        </Button>
      ))}
    </section>
  );
}
