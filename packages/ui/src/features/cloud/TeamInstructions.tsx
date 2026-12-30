import { createCloudKnowledgeApi, type CloudKnowledge } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { TURN_CONTEXT_LIMITS } from '@qlan-ro/mainframe-types';
import { InstructionsField } from '../projects/settings/InstructionsField';
import { useInstructionDraft } from '../projects/settings/use-instruction-draft';
import { rememberKnowledge, type ProjectAccess } from './project-knowledge';

type Props = ProjectAccess & { value: CloudKnowledge };

/** Project instructions everyone in a shared project reads. Only the owner edits them. */
export function TeamInstructions({ access, editSlot }: { access: Props; editSlot: HTMLElement | null }) {
  const { account, project, value } = access;
  const owner = project.role === 'owner';
  const key = JSON.stringify(['team', account.profile.id, project.membershipId]);
  const draft = useInstructionDraft(key, value.instructions, async (text) => {
    const api = createCloudKnowledgeApi(account.transport, project.id);
    const remember = (data: CloudKnowledge) => rememberKnowledge({ account, project }, data);
    try {
      remember(await api.save({ revision: value.revision, instructions: text.trim() }));
    } catch (error) {
      await api.get().then(remember, () => undefined);
      throw error;
    }
  });
  return (
    <InstructionsField
      editSlot={editSlot}
      draft={draft}
      latest={value.instructions}
      readOnly={!owner}
      maxBytes={TURN_CONTEXT_LIMITS.projectInstructions}
      saveLabel="Save for everyone"
      saveTestId="save-team-instructions"
      note={
        owner
          ? 'Everyone in this project can read these. Changes apply from each bot’s next turn.'
          : 'Only the project owner can change these.'
      }
    />
  );
}
