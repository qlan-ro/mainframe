/** The form's lines for what a new worktree gets besides its branch: the files Git ignores, and commands to run first. */
import { useId, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FadeLabel } from '@/components/ui/fade-label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useWorktreeContents } from './use-worktree-contents';

const DETAIL = 'text-xs text-muted-foreground';

interface LineProps {
  testId: string;
  checked: boolean;
  onCheckedChange: (on: boolean) => void;
  /** Nothing is picked, so there is nothing to tick. */
  empty?: boolean;
  label: ReactNode;
  detail?: ReactNode;
  /** Names what Change… changes. */
  changes: string;
  panel: ReactNode;
  onPanelClosed?: () => void;
}

function ContentsLine({ testId, checked, onCheckedChange, empty, label, detail, ...props }: LineProps) {
  const id = useId();
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        className="mt-0.5"
        data-testid={testId}
        checked={checked && !empty}
        disabled={empty}
        aria-describedby={detail ? `${id}-detail` : undefined}
        onCheckedChange={(on) => onCheckedChange(on === true)}
      />
      <div className="flex min-w-0 flex-1 flex-col text-body">
        <label htmlFor={id} className="flex min-w-0">
          <FadeLabel>{label}</FadeLabel>
        </label>
        {detail && (
          <span id={`${id}-detail`} className="flex min-w-0">
            <FadeLabel className={DETAIL}>{detail}</FadeLabel>
          </span>
        )}
      </div>
      <Popover onOpenChange={(open) => !open && props.onPanelClosed?.()}>
        <PopoverTrigger asChild>
          <Button
            variant="link"
            className="h-5 shrink-0 px-0 text-body"
            data-testid={`${testId}-change`}
            aria-label={`Change… ${props.changes}`}
          >
            Change…
          </Button>
        </PopoverTrigger>
        <PopoverContent side="right" align="end" collisionPadding={8} className="w-75 gap-0 p-1">
          {props.panel}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function PanelTitle({ children, ...props }: { children: ReactNode; id?: string; htmlFor?: string }) {
  return (
    <label className="block px-2.5 pt-2 pb-1 text-xs font-semibold text-muted-foreground" {...props}>
      {children}
    </label>
  );
}

function FilesPanel({
  files,
  picked,
  onPick,
}: {
  files: string[];
  picked: string[];
  onPick: (files: string[]) => void;
}) {
  const title = useId();
  return (
    <>
      <PanelTitle id={title}>Copy to new worktrees</PanelTitle>
      <div role="group" aria-labelledby={title} className="max-h-72 overflow-y-auto">
        {files.map((file) => {
          const on = picked.includes(file);
          return (
            <button
              key={file}
              type="button"
              role="checkbox"
              aria-checked={on}
              data-testid={`composer-worktree-file-${file}`}
              onClick={() =>
                onPick(
                  on
                    ? picked.filter((each) => each !== file)
                    : files.filter((each) => each === file || picked.includes(each)),
                )
              }
              className="flex h-7 w-full items-center gap-2 rounded-md px-2.5 text-left font-mono text-xs hover:bg-sidebar-accent focus-visible:focus-line-inset"
            >
              <FadeLabel className="flex-1">{file}</FadeLabel>
              <Check aria-hidden className={cn('size-3.5 shrink-0 text-ink-secondary', !on && 'invisible')} />
            </button>
          );
        })}
      </div>
      <p className={cn(DETAIL, 'mx-1 mt-1 border-t px-1.5 pt-2 pb-1.5')}>
        Kept in <code className="font-mono text-foreground">.worktreeinclude</code>, a file in your project that Claude
        Code reads too.
      </p>
    </>
  );
}

function CommandsPanel({ text, onType }: { text: string; onType: (text: string) => void }) {
  const field = useId();
  return (
    <>
      <PanelTitle htmlFor={field}>Run in new worktrees</PanelTitle>
      <div className="px-2.5 pb-2">
        <Textarea
          id={field}
          data-testid="composer-worktree-commands"
          className="mb-2 max-h-48 font-mono text-xs"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={text}
          onChange={(event) => onType(event.target.value)}
        />
        <p className={DETAIL}>
          One command per line. Kept for this project, also for tasks and automations that get a worktree.
        </p>
      </div>
    </>
  );
}

interface NewWorktreeContentsProps {
  port: number;
  projectId: string;
  folder?: string;
  localId: string;
}

export function NewWorktreeContents(props: NewWorktreeContentsProps) {
  const { contents, offered, change, pickFiles, typeCommands, keepCommands } = useWorktreeContents(props);
  const [typed, setTyped] = useState<string>();
  if (!contents || !offered) return null;
  const { files, copy, commands, run } = contents;
  const [first, ...others] = commands;
  return (
    // The menu around it is a list that takes Enter, the arrows and typing for itself.
    <div
      data-testid="composer-worktree-contents"
      className="flex flex-col gap-2 border-t px-2.5 py-2.5"
      onKeyDown={(event) => event.key !== 'Escape' && event.stopPropagation()}
    >
      {offered.files.length > 0 && (
        <ContentsLine
          testId="composer-worktree-copy"
          checked={copy}
          empty={files.length === 0}
          onCheckedChange={(on) => change({ copy: on })}
          label="Copy files that Git ignores"
          detail={files.length > 0 && <span className="font-mono">{files.join(', ')}</span>}
          changes="the files to copy"
          panel={<FilesPanel files={offered.files} picked={files} onPick={pickFiles} />}
        />
      )}
      <ContentsLine
        testId="composer-worktree-run"
        checked={run}
        empty={!first}
        onCheckedChange={(on) => change({ run: on })}
        label={
          first ? (
            <>
              Run <code className="font-mono text-xs">{first}</code>
              {others.length > 0 && ` and ${others.length} more`} first
            </>
          ) : (
            'Run commands first'
          )
        }
        detail={offered.lockFile && typed === undefined && first ? `The project has a ${offered.lockFile}` : undefined}
        changes="the commands"
        panel={
          <CommandsPanel
            text={typed ?? commands.join('\n')}
            onType={(text) => {
              setTyped(text);
              typeCommands(text);
            }}
          />
        }
        onPanelClosed={() => typed !== undefined && keepCommands(typed)}
      />
    </div>
  );
}
