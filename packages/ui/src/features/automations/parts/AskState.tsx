import { StateWord } from '@/features/shared/StateWord';
import { useAskReason } from '../data/use-ask-reason';

/** Permission, Question or Plan, whichever this run waits for. */
export function AskState({ chatId }: { chatId?: string | null }) {
  return <StateWord state={useAskReason(chatId)} />;
}
