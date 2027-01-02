import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useExchangeAnchors } from '../projects/consults/exchange-anchors';
import { useConsultLinks } from '../projects/placement/consult-links';

function belongsTo(key: string, worker: string, chat: string) {
  try {
    const home: unknown = JSON.parse(key);
    return Array.isArray(home) && home[0] === worker && home[2] === chat;
  } catch {
    return false;
  }
}

export function OtherAnswers({ chatId }: { chatId: string }) {
  const worker = getActiveDaemon().id;
  const sessions = useExchangeAnchors((s) => s.bySession);
  const links = useConsultLinks((s) => s.byHome);
  const keys = Object.keys(sessions).filter((key) => belongsTo(key, worker, chatId));
  const shared = keys
    .flatMap((key) => Object.keys(sessions[key] ?? {}))
    .filter((key) => key.startsWith('["shared",')).length;
  const remote = Object.entries(links)
    .filter(([key]) => belongsTo(key, worker, chatId))
    .flatMap(([, rows]) => rows).length;
  return (
    <>
      {shared > 0 && (
        <p className="text-xs">
          {shared === 1 ? 'One answer from a shared bot stays here.' : `${shared} answers from shared bots stay here.`}
        </p>
      )}
      {remote > 0 && (
        <p className="text-xs">
          {remote === 1
            ? 'One answer from a bot on another worker stays here.'
            : `${remote} answers from bots on other workers stay here.`}
        </p>
      )}
    </>
  );
}
