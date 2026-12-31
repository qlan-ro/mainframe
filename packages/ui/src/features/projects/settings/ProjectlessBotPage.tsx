import { useState } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { mfToast } from '@/lib/toast';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { refreshBots } from '../bot-directory';
import { useProjectSettings } from '../project-settings-store';
import { BackArrow } from './BackArrow';
import { RemoveBot, type Asked } from './BotDialogs';
import { BotMenu } from './BotMenu';
import { FacePicker } from './FacePicker';
import { PrivateBotPage } from './PrivateBotPage';
import { useBotRows } from './use-bot-rows';
import { navigate } from './use-bot-navigation';
import { usePageFocus } from './use-page-focus';

/** The settings of a bot without a project, over its own chat. */
export function ProjectlessBotPage({ bot, directory }: { bot: ProjectBot; directory: BotDirectory }) {
  const port = useDaemonPort();
  const { rows, origin } = useBotRows(NO_PROJECT, directory);
  const [asked, ask] = useState<Asked>();
  const { page, back } = usePageFocus();
  const row = rows.find(({ id }) => id === bot.id);
  if (!row) return null;
  const reread = () => refreshBots(port, NO_PROJECT);
  const close = () => useProjectSettings.getState().close(NO_PROJECT);
  function saved(name: string) {
    void reread();
    close();
    mfToast.success(`Saved ${name}`);
  }
  return (
    <section
      ref={page}
      aria-label="Bot settings"
      data-testid="projectless-bot-settings"
      className="min-h-0 min-w-0 flex-1 overflow-y-auto"
    >
      <div className="mx-auto w-full max-w-3xl px-6 pt-5 pb-8">
        <div className="mb-4 flex items-center gap-1">
          <BackArrow ref={back} to="chat" testId="projectless-bot-back" onClick={() => navigate(close)} />
          <FacePicker row={row} changed={reread} />
          <h1 className="min-w-0 flex-1 text-lg font-semibold text-foreground">
            <FadeLabel>{row.name}</FadeLabel>
          </h1>
          <BotMenu row={row} ask={ask} />
        </div>
        <PrivateBotPage row={row} origin={origin} projectName="this bot" close={close} saved={() => saved(row.name)} />
      </div>
      {asked && (
        <RemoveBot
          row={row}
          anchor={asked.anchor}
          origin={origin}
          removed={reread}
          close={() => {
            ask(undefined);
            close();
          }}
          cancel={() => ask(undefined)}
        />
      )}
    </section>
  );
}
