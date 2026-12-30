import { useState } from 'react';
import type { CredentialStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { problemText } from '@/features/credentials/problems';
import { Warning } from '@/features/credentials/Warning';
import { credentialsApi } from '@/lib/api/credentials';
import { mfToast } from '@/lib/toast';
import { workerInSentence } from '@/lib/daemon/local-target';

interface Props {
  status: CredentialStatus;
  worker: string;
  /** Mainframe runs apart from the person's desktop there, so it never reaches a keychain. */
  overSsh: boolean;
  onChanged: () => void;
}

/** Where values go on this worker, when that needs saying. */
export function StorageNotice({ status, worker, overSsh, onChanged }: Props) {
  const where = workerInSentence(worker);
  switch (status.storage) {
    case 'keychain':
      return null;
    case 'locked':
      return (
        <Warning quiet testId="credentials-locked" title={`The keychain on ${where} is locked`}>
          <p>Unlock it to add or use credentials. Nothing is saved anywhere else meanwhile.</p>
          <Act testId="credentials-locked-retry" label="Check again" onClick={onChanged} />
        </Warning>
      );
    case 'unavailable':
      return status.plaintextAllowed ? (
        <Offer status={status} where={where} worker={worker} overSsh={overSsh} onChanged={onChanged} />
      ) : (
        <Warning quiet testId="credentials-no-keychain" title={`Mainframe can’t use the keychain on ${where}`}>
          <p>Every Mac has one, so it was probably turned off for Mainframe. Until it works, nothing new is saved.</p>
          <Act testId="credentials-no-keychain-retry" label="Check again" onClick={onChanged} />
        </Warning>
      );
    case 'plaintext':
      return (
        <Warning quiet testId="credentials-plaintext" title={`Values on ${where} are not encrypted`}>
          <p>{EXPOSED}</p>
          <Choice accept={false} label="Stop saving new values there" worker={worker} onChanged={onChanged} />
        </Warning>
      );
  }
}

const EXPOSED =
  'They are in a file that only your user account can open. Every program that runs as you can read it, agents included.';

function Offer({ status, where, worker, overSsh, onChanged }: Props & { where: string }) {
  return (
    <Warning quiet testId="credentials-offer-plaintext" title={`Mainframe has no keychain on ${where}`}>
      <p>
        {overSsh
          ? 'On a worker added over SSH, Mainframe can only save values in a file, even if that computer has a keychain. '
          : 'Mainframe can save values in a file instead. '}
        It isn’t encrypted. Only your user account can open it, but every program that runs as you can read it, agents
        included.
        {!overSsh && ' Set up a keychain if you can, for example GNOME Keyring or KWallet.'}
      </p>
      {status.plaintextEntries > 0 && (
        <p className="mt-1">
          {status.plaintextEntries === 1 ? 'One value is' : `${status.plaintextEntries} values are`} already in that
          file.
        </p>
      )}
      <Choice accept label="Save in a file without encryption" worker={worker} onChanged={onChanged} />
    </Warning>
  );
}

function Act({ testId, label, busy, onClick }: { testId: string; label: string; busy?: boolean; onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" className="mt-2" data-testid={testId} busy={busy} onClick={onClick}>
      {label}
    </Button>
  );
}

function Choice(props: { accept: boolean; label: string; worker: string; onChanged: () => void }) {
  const { accept, label, worker, onChanged } = props;
  const [busy, setBusy] = useState(false);
  async function choose() {
    setBusy(true);
    try {
      await credentialsApi.acceptPlaintext(accept);
      onChanged();
    } catch (error) {
      mfToast.error('This choice wasn’t saved', { description: problemText(error, worker) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Act
      testId={accept ? 'credentials-accept-plaintext' : 'credentials-stop-plaintext'}
      label={label}
      busy={busy}
      onClick={() => void choose()}
    />
  );
}
