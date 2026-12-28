import { StateIcon, StateWord } from '@/features/shared/StateWord';
import { useAskReason } from '../data/use-ask-reason';

/** Permission, Question or Plan, whichever this run waits for. */
export function AskState({ chatId, icon = false }: { chatId?: string | null; icon?: boolean }) {
  const reason = useAskReason(chatId);
  return icon ? <StateIcon state={reason} /> : <StateWord state={reason} />;
}
