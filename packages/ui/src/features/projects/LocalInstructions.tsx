import { useState } from 'react';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { saveInstructions } from './bot-directory';

type Props = { projectId: string; directory: BotDirectory; close: () => void; personal?: boolean };

function useEditor({ projectId, directory, close, personal }: Props) {
  const port = useDaemonPort();
  const [initial] = useState(directory);
  const [text, setText] = useState(personal ? initial.myInstructions : initial.projectInstructions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      await saveInstructions(port, projectId, {
        revision: initial.revision,
        projectInstructions: personal ? initial.projectInstructions : text,
        myInstructions: personal ? text : initial.myInstructions,
      });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save instructions.');
      setBusy(false);
    }
  }
  return { text, setText, busy, error, save };
}
export function LocalInstructions(props: Props) {
  const { personal } = props;
  const { text, setText, busy, error, save } = useEditor(props);
  return (
    <div className="grid gap-3 pt-2">
      <Label className="grid gap-2">
        {personal ? 'My instructions' : 'Project instructions'}
        <Textarea
          data-testid={personal ? 'personal-instructions-input' : 'project-instructions-input'}
          disabled={busy}
          className="min-h-28"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Label>
      <p className="text-sm text-muted-foreground">
        {personal
          ? 'Only your coordinator sees these preferences. Project instructions take priority.'
          : 'Changes apply to your project bots on the next turn.'}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        className="justify-self-end"
        disabled={busy}
        onClick={() => void save()}
        data-testid={personal ? 'save-personal-instructions' : 'save-instructions'}
      >
        {personal ? 'Save my instructions' : 'Save instructions'}
      </Button>
    </div>
  );
}
