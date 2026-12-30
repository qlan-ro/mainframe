import { FileIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { ON_HOVER } from './LibraryRow';

interface Props {
  paths: string[];
  /** The file the draft shows first. */
  first: string;
  onFirst: (path: string) => void;
  onRemove: (path: string) => void;
}

export function ChosenFiles({ paths, first, onFirst, onRemove }: Props) {
  if (paths.length === 0) return null;
  return (
    <section aria-label="Chosen files" className="flex shrink-0 flex-col gap-1">
      <h3 className="text-label font-medium text-muted-foreground">
        {paths.length} {paths.length === 1 ? 'file' : 'files'} chosen
      </h3>
      <ul className="-mx-2 max-h-32 overflow-auto" data-testid="artifact-library-capture-selected">
        {paths.map((path) => (
          <li
            key={path}
            className="group/row flex h-7 min-w-0 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted"
          >
            <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <FadeLabel className="flex-1">{path}</FadeLabel>
            {paths.length > 1 &&
              (path === first ? (
                <Badge variant="secondary" data-testid={`artifact-library-capture-entry-badge-${path}`}>
                  Opens first
                </Badge>
              ) : (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className={ON_HOVER}
                  data-testid={`artifact-library-capture-entrypoint-${path}`}
                  onClick={() => onFirst(path)}
                >
                  Open first
                </Button>
              ))}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`Remove ${path}`}
              className={ON_HOVER}
              data-testid={`artifact-library-capture-remove-${path}`}
              onClick={() => onRemove(path)}
            >
              <XIcon />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
