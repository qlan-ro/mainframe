/** The actions bar over an open artifact, laid out like the browser tab's toolbar. */
import { ArtifactTabContext, useArtifactLabel, useLeavePage } from './tab-context';
import { useContext, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, Lock, RotateCw, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/hint';
import { InputGroup, InputGroupAddon, InputGroupButton } from '@/components/ui/input-group';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FadeLabel } from '@/components/ui/fade-label';

export interface ArtifactView<V extends string> {
  value: V;
  label: string;
  icon: LucideIcon;
  count?: number;
}

interface FilesProps {
  files: string[];
  path: string;
  changed?: string[];
  onPath: (path: string) => void;
}

interface Props<V extends string> extends Partial<FilesProps> {
  title: string;
  isPrivate?: boolean;
  views?: ArtifactView<V>[];
  view?: V;
  onView?: (view: V) => void;
  onReload?: () => void;
  onBack: () => void;
  onClose: () => void;
  /** Sits at the end of the location field, as the browser tab's link actions do. */
  linkAction?: ReactNode;
  versionMenu?: ReactNode;
  children?: ReactNode;
}

function FilePicker({ files, path, changed = [], onPath }: FilesProps) {
  const leave = useLeavePage();
  if (files.length < 2) return <FadeLabel>{path}</FadeLabel>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <InputGroupButton
          data-testid="artifact-file"
          aria-label={`File: ${path}`}
          className="-ml-1.5 min-w-0 text-meta"
        >
          <FadeLabel>{path}</FadeLabel>
          {changed.length > 0 && <span className="size-1.5 shrink-0 rounded-full bg-warning-dot" aria-hidden />}
          <ChevronDown aria-hidden />
        </InputGroupButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-auto max-w-80">
        <DropdownMenuRadioGroup
          value={path}
          onValueChange={(next) => {
            if (next !== path) leave(() => onPath(next));
          }}
        >
          {files.map((file) => (
            <DropdownMenuRadioItem key={file} value={file} data-testid={`artifact-file-${file}`}>
              <FadeLabel>{file}</FadeLabel>
              {changed.includes(file) && <span className="text-meta text-warning">Unsaved</span>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Location<V extends string>({ title, isPrivate, files, path, changed, onPath, ...bar }: Props<V>) {
  const tab = useArtifactLabel(title, isPrivate);
  return (
    <InputGroup className="h-6 min-w-52 flex-1 rounded-md border-transparent bg-chrome-chip shadow-none dark:bg-chrome-chip">
      <InputGroupAddon className="gap-1">
        {!tab && (
          <Hint label="Back to artifacts">
            <InputGroupButton
              data-testid="artifact-back"
              size="icon-xs"
              aria-label="Back to artifacts"
              onClick={bar.onBack}
            >
              <ArrowLeft />
            </InputGroupButton>
          </Hint>
        )}
        {bar.onReload && (
          <Hint label="Reload">
            <InputGroupButton data-testid="artifact-reload" size="icon-xs" aria-label="Reload" onClick={bar.onReload}>
              <RotateCw />
            </InputGroupButton>
          </Hint>
        )}
      </InputGroupAddon>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 px-2 text-meta text-ink-secondary">
        {!tab && isPrivate && <Lock className="size-3 shrink-0" aria-label="Private" />}
        {!tab && <FadeLabel data-testid="artifact-title">{title}</FadeLabel>}
        {bar.versionMenu}
        {path && onPath && files && (
          <>
            {(!tab || bar.versionMenu) && <span aria-hidden>/</span>}
            <FilePicker files={files} path={path} changed={changed} onPath={onPath} />
          </>
        )}
      </div>
      {bar.linkAction && <InputGroupAddon align="inline-end">{bar.linkAction}</InputGroupAddon>}
    </InputGroup>
  );
}

function ViewTabs<V extends string>({ views = [], view, onView }: Pick<Props<V>, 'views' | 'view' | 'onView'>) {
  return (
    <Tabs value={view} onValueChange={(v) => onView?.(v as V)} activationMode="manual" className="shrink-0">
      <TabsList aria-label="Artifact view" className="gap-px rounded-md p-0.5 group-data-horizontal/tabs:h-6">
        {views.map(({ value, label, icon: Icon, count }) => (
          <TabsTrigger
            key={value}
            value={value}
            data-testid={`artifact-view-${value}`}
            className="flex-none gap-1 px-2 text-xs [&_svg:not([class*='size-'])]:size-3"
          >
            <Icon aria-hidden />
            <span className="@max-3xl/artifact:sr-only">{label}</span>
            {!!count && <span className="tabular-nums">{count}</span>}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function ArtifactBar<V extends string>({ children, ...props }: Props<V>) {
  const tab = useContext(ArtifactTabContext);
  return (
    <div
      role="toolbar"
      aria-label="Artifact actions"
      data-testid="artifact-bar"
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-background px-2',
        tab ? 'min-h-8' : 'min-h-10 py-1',
      )}
    >
      <Location {...props} />
      {props.views && <ViewTabs views={props.views} view={props.view} onView={props.onView} />}
      {children}
      {!tab && (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Close artifacts"
          data-testid="artifact-close"
          onClick={props.onClose}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
