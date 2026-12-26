/** What goes along with a chat and what stays behind: the one review for workers, people and taking over. */
import { useId, type ReactNode } from 'react';
import { ChevronRight, TriangleAlert } from 'lucide-react';
import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ignoringKeeps, secretFiles, sizeText } from './review-rules';

type Git = MoveReview['git'];
type Listing<T> = { total: number; items: T[] };
type Change = Git['staged']['items'][number];

const KINDS: Record<Change['kind'], string> = {
  added: 'new',
  modified: 'edited',
  deleted: 'deleted',
  typeChanged: 'type changed',
};

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <h3 id={id} className="text-sm font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

const ITEM = 'text-xs font-medium text-muted-foreground';

export function Section<T>({
  title,
  list,
  render,
}: {
  title: string;
  list: Listing<T>;
  render: (item: T) => ReactNode;
}) {
  if (!list.total) return null;
  const more = list.total - list.items.length;
  const rows = (
    <ul className="flex min-w-0 flex-col gap-0.5 font-mono text-xs">
      {list.items.map((item, i) => (
        <li key={i} className="wrap-anywhere">
          {render(item)}
        </li>
      ))}
      {more > 0 && <li className="font-sans text-muted-foreground">and {more} more</li>}
    </ul>
  );
  const summary = (
    <>
      {title} · {list.total}
    </>
  );
  if (list.total > 3)
    return (
      <details>
        <summary
          data-testid={'hand-off-list-' + title.toLowerCase().replace(/ /g, '-')}
          className={ITEM + ' cursor-pointer'}
        >
          {summary}
        </summary>
        {rows}
      </details>
    );
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h4 className={ITEM}>{summary}</h4>
      {rows}
    </section>
  );
}

const path = (change: Change) => change.path;
const pathAndKind = (change: Change) => (
  <>
    {change.path} <span className="font-sans text-muted-foreground">{KINDS[change.kind]}</span>
  </>
);
const listOf = (items: Change[]): Listing<Change> => ({ total: items.length, items });

/** Edits and new files apart, or together when the worker only counted some: their share isn't known then. */
function Uncommitted({ list }: { list: Git['unstaged'] }) {
  if (list.items.length < list.total)
    return <Section title="Uncommitted edits and new files" list={list} render={pathAndKind} />;
  const edits = list.items.filter((change) => change.kind !== 'added');
  const added = list.items.filter((change) => change.kind === 'added');
  return (
    <>
      <Section title="Uncommitted edits" list={listOf(edits)} render={pathAndKind} />
      <Section title="New files" list={listOf(added)} render={path} />
    </>
  );
}

export function GitChanges({ git }: { git: Pick<Git, 'staged' | 'unstaged'> }) {
  return (
    <>
      <Section title="Staged" list={git.staged} render={pathAndKind} />
      <Uncommitted list={git.unstaged} />
    </>
  );
}

function Conversation({ rows }: { rows: PrivateForkRow[] }) {
  return (
    <Collapsible retain={false} className="min-w-0">
      <CollapsibleTrigger
        data-testid="hand-off-conversation"
        className="group/conversation flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:focus-line"
      >
        Conversation · {rows.length} {rows.length === 1 ? 'message' : 'messages'}
        <ChevronRight className="size-3 group-data-[state=open]/conversation:rotate-90" aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="mt-1 max-h-48 overflow-auto rounded-md border border-border p-2 text-xs">
          {rows.map((row, i) => (
            <li key={i} className="py-1 whitespace-pre-wrap wrap-anywhere">
              <span className="font-medium capitalize">{row.role}</span>: {row.text}
            </li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}

const NEW_SECRET = 'Git doesn’t ignore it, and it can hold passwords or keys. Add it to .gitignore to keep it here.';
const TRACKED_SECRET =
  'That can include passwords or keys. .gitignore doesn’t help with files Git already tracks: take them out of your changes and unpushed commits first.';

/** `arrived` words it for the recipient, who already has the files. */
export function SecretWarning({ git, arrived = false }: { git: Git; arrived?: boolean }) {
  const names = secretFiles(git);
  if (!names) return null;
  return (
    <Alert className="border-warning-border bg-warning-surface" data-testid="hand-off-secrets">
      <TriangleAlert className="text-warning" />
      <AlertTitle className="line-clamp-none">
        {names} {arrived ? 'came along' : 'would go along'}
      </AlertTitle>
      <AlertDescription className="text-foreground">
        {arrived && 'It can hold passwords or keys. Your agent will be able to read it.'}
        {!arrived && (ignoringKeeps(git) ? NEW_SECRET : TRACKED_SECRET)}
      </AlertDescription>
    </Alert>
  );
}

export function Commits({ title, git }: { title: string; git: Git }) {
  return (
    <Section
      title={title}
      list={git.commits}
      render={(commit) => (
        <>
          {commit.sha.slice(0, 8)} <span className="font-sans">{commit.subject}</span>
        </>
      )}
    />
  );
}

function branchText(git: Git) {
  const branch = git.branch ? `Branch ${git.branch}` : 'No branch checked out';
  const changed = git.commits.total + git.staged.total + git.unstaged.total > 0;
  return `${branch} · ${changed ? `${sizeText(git.payloadBytes)} of changes` : 'no Git changes to copy'}`;
}

function NextStep({ text }: { text: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-1" data-testid="hand-off-next-step">
      <h4 className={ITEM}>The agent carries on there with</h4>
      <p className="text-xs wrap-anywhere">{text}</p>
    </section>
  );
}

interface TravelReviewProps extends Pick<MoveReview, 'git' | 'scheduled' | 'losses'> {
  rows: PrivateForkRow[];
  nextStep?: string;
}

export function TravelReview({ git, rows, scheduled, losses, nextStep }: TravelReviewProps) {
  return (
    <>
      <SecretWarning git={git} />
      <Group title="Stays here or stops">
        <Section
          title="Scheduled work, which stops"
          list={{ total: scheduled.length, items: scheduled }}
          render={(title) => <span className="font-sans">{title}</span>}
        />
        <Section
          title="Answers from bots"
          list={{ total: losses.length, items: losses }}
          render={({ bot, question }) => (
            <span className="font-sans">
              {bot}: {question}
            </span>
          )}
        />
        <Section title="Files Git ignores" list={git.ignored} render={(file) => file} />
        <p className="text-xs text-muted-foreground">Your sign-ins and private memory are not copied.</p>
      </Group>
      <Group title="Goes along">
        <Conversation rows={rows} />
        {nextStep && <NextStep text={nextStep} />}
        <p className={ITEM}>{branchText(git)}</p>
        <Commits title="Unpushed commits" git={git} />
        <GitChanges git={git} />
      </Group>
    </>
  );
}
