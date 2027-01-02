/** What goes along with a chat and what stays behind: the one review for workers, people and taking over. */
import type { ReactNode } from 'react';
import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { SectionHeader } from '@/components/ui/section-header';
import { OtherAnswers } from './OtherAnswers';
import { Fold, ITEM, Section } from './ListSection';
import { sizeText } from './review-rules';
import { KeptHere, Secrets, type Keeping } from './SecretFiles';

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
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <SectionHeader className="p-0">{title}</SectionHeader>
      {children}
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
  const title = `Session · ${rows.length} ${rows.length === 1 ? 'message' : 'messages'}`;
  return (
    <Fold title={title} testId="hand-off-conversation">
      <ol className="text-xs">
        {rows.map((row, i) => (
          <li key={i} className="py-1 whitespace-pre-wrap wrap-anywhere">
            <span className="font-medium capitalize">{row.role}</span>: {row.text}
          </li>
        ))}
      </ol>
    </Fold>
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
  chatId: string;
  rows: PrivateForkRow[];
  nextStep?: string;
  keeping?: Keeping;
  checking?: boolean;
}

export function TravelReview(props: TravelReviewProps) {
  const { git, rows, scheduled, losses, nextStep, checking = false } = props;
  const files = losses.filter((loss) => loss.kind === 'attachment');
  const answers = losses.filter((loss) => loss.kind === 'botAnswer');
  // Until the worker answered, a file it still counts is only on its way to staying.
  const counted = (file: string) => checking && git.secrets.items.includes(file);
  const keeping = props.keeping && { ...props.keeping, files: props.keeping.files.filter((file) => !counted(file)) };
  return (
    <>
      <Secrets git={git} keeping={keeping} checking={checking} />
      <Group title="Stays here or stops">
        {keeping ? (
          <KeptHere keeping={keeping} checking={checking} />
        ) : (
          git.leftOut && <Section title="Kept here by you" list={git.leftOut} render={(file) => file} />
        )}
        <Section
          title="Scheduled work, which stops"
          list={{ total: scheduled.length, items: scheduled }}
          render={(title) => <span className="font-sans">{title}</span>}
        />
        <Section
          title="Answers from bots"
          list={{ total: answers.length, items: answers }}
          render={({ bot, question, reason }) => (
            <span className="font-sans">
              {bot}: {question}{' '}
              <span className="text-muted-foreground">
                {reason === 'unfinished' ? 'Answer incomplete' : 'Answer unavailable'}
              </span>
            </span>
          )}
        />
        <OtherAnswers chatId={props.chatId} />
        <Section
          title="Message attachments"
          list={{ total: files.length, items: files }}
          render={(item) => item.name}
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
