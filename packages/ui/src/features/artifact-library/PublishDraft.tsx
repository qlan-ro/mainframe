import { useRef, useState } from 'react';
import type { CloudArtifactVersion } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { mfToast } from '@/lib/toast';
import { PublishDialog } from '../published-artifacts/PublishDialog';
import { readReceipt, saveReceipt, type PublicationReceipt } from '../published-artifacts/publication-receipt';
import { KeptForm } from '../shared/KeptForm';
import { available } from './availability';
import { errorMessage } from './draft-files';
import type { DraftSource } from './draft-source';
import { publishedBase, type LibraryAccess } from './library-access';
import { linkPublication } from './publication-link';

export type PublishedVersion = Pick<CloudArtifactVersion, 'artifactId' | 'version'>;

interface Props {
  access: LibraryAccess;
  source: DraftSource;
  draft: ArtifactDraft;
  /** The draft has unsaved edits, which publishing would leave out. */
  disabled: boolean;
  /** Why nobody can publish now. A publish already open stays open. */
  block?: string;
  onUpdate: (draft: ArtifactDraft) => void;
  onPublished: (version: PublishedVersion) => void;
}

const NEWER = 'Your newer edits stay in the draft. Publish them after a fresh review.';
const UNSAVED = 'Save your edits before publishing';

function sameContent(a: ArtifactDraft, b: ArtifactDraft) {
  return a.revision === b.revision && a.base?.artifactId === b.base?.artifactId && a.base?.version === b.base?.version;
}

function usePublicationNotice(draft: ArtifactDraft, signal: AbortSignal) {
  const notified = useRef<number | undefined>(undefined);
  function accepted({ version }: CloudArtifactVersion, revision: number) {
    if (signal.aborted) return;
    const newer = draft.revision > revision;
    notified.current = newer ? revision : undefined;
    mfToast.success(`Published ${draft.title} · v${version}`, {
      description: newer ? NEWER : undefined,
    });
  }
  function linked(updated: ArtifactDraft, receipt: PublicationReceipt) {
    if (updated.revision > receipt.revision && notified.current !== receipt.revision) mfToast.info(NEWER);
  }
  return { accepted, linked };
}

function usePublisher({ access, source, draft, disabled, onUpdate, onPublished }: Props) {
  const { accepted, linked } = usePublicationNotice(draft, access.account.signal);
  const [review, setReview] = useState(false);
  const [linking, setLinking] = useState(false);
  const { account, project } = access;
  const scope = {
    accountId: account.profile.id,
    worker: source.workerId,
    membershipId: project.membershipId,
    projectId: draft.projectId,
    draftId: draft.id,
  };
  async function check() {
    if (disabled) throw new Error(UNSAVED);
    const latest = await source.get(draft.id);
    account.signal.throwIfAborted();
    if (!source.reachesWorker() || !sameContent(latest, draft) || !available(latest, access))
      throw new Error('The draft changed. Reopen it to review the latest files.');
  }
  async function link(receipt: PublicationReceipt) {
    const updated = await linkPublication({ source, draft, scope, receipt, signal: account.signal });
    if (account.signal.aborted || !source.reachesWorker()) return;
    linked(updated, receipt);
    onUpdate(updated);
    setReview(false);
    onPublished(receipt.base);
  }
  async function published({ artifactId, version }: CloudArtifactVersion, revision: number) {
    const receipt = { base: publishedBase(project, artifactId, version), revision };
    saveReceipt(scope, receipt);
    if (!source.reachesWorker()) throw new Error('Published. Return to the original worker to update your draft.');
    await link(receipt);
  }
  async function open() {
    const receipt = readReceipt(scope);
    if (!receipt) return setReview(true);
    setLinking(true);
    try {
      await link(receipt);
    } catch (error) {
      mfToast.error('Couldn’t link the published version', { description: errorMessage(error, 'Try again.') });
    } finally {
      setLinking(false);
    }
  }
  return { scope, linking, review, setReview, open, check, accepted, published };
}

interface ButtonProps {
  disabled: boolean;
  /** Why it is greyed. */
  hint?: string;
  onClick?: () => void;
}

export function PublishButton({ disabled, hint, onClick }: ButtonProps) {
  return (
    <Hint label={hint}>
      <Button
        size="xs"
        data-testid="draft-publish"
        disabled={disabled}
        disabledReason={disabled ? hint : undefined}
        onClick={onClick}
      >
        Publish…
      </Button>
    </Hint>
  );
}

export function PublishDraft(props: Props) {
  const { scope, linking, review, setReview, open, check, accepted, published } = usePublisher(props);
  const { disabled, block, draft, access } = props;
  return (
    <>
      <PublishButton
        disabled={disabled || linking || !!block}
        hint={block ?? (disabled ? UNSAVED : undefined)}
        onClick={() => void open()}
      />
      <KeptForm open={review} onOpen={() => setReview(true)} onClose={() => setReview(false)}>
        {(close) => (
          <PublishDialog
            draft={draft}
            base={draft.base}
            scope={scope}
            api={access.api}
            beforePublish={check}
            onAccepted={accepted}
            onPublished={published}
            onClose={close}
          />
        )}
      </KeptForm>
    </>
  );
}
