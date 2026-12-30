import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { saveInstructions } from './bot-directory';
import { InstructionsField } from './settings/InstructionsField';
import { useInstructionDraft } from './settings/use-instruction-draft';

interface Props {
  projectId: string;
  directory: BotDirectory;
  editSlot: HTMLElement | null;
  reload: () => void;
}

/** Project instructions kept on this worker, for a project nobody else shares. */
export function LocalInstructions({ projectId, directory, editSlot, reload }: Props) {
  const port = useDaemonPort();
  const { revision, projectInstructions, myInstructions } = directory;
  const key = JSON.stringify(['local', getActiveDaemon().id, projectId]);
  const draft = useInstructionDraft(key, projectInstructions, async (text) => {
    try {
      await saveInstructions(port, projectId, { revision, projectInstructions: text, myInstructions });
    } catch (error) {
      reload();
      throw error;
    }
  });
  return (
    <InstructionsField
      editSlot={editSlot}
      draft={draft}
      latest={projectInstructions}
      saveLabel="Save instructions"
      saveTestId="save-instructions"
      note="Changes apply from each bot’s next turn."
    />
  );
}
