/** A command and what it printed. On touch, where the row names the command in words, the body keeps it whole. */
import { useBackgroundStart } from '../../messages/turn/use-background-start';
import { isTouchTranscript } from '../../transcript-density';
import { printedText, resolveResultText } from '../shared';
import { argText, runsInBackground } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import type { ToolPart, ToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { BackgroundOutput } from './BackgroundOutput';
import { ResultText } from './ResultText';
import { TerminalBody } from './TerminalBody';

export function ShellBody({ part, status }: { part: ToolPart; status: ToolStatus }) {
  const { text, truncated } = resolveResultText(part.result, printedText);
  const background = useBackgroundStart(part.toolCallId) !== undefined || runsInBackground(part);
  const command = argText(part, 'command') || argText(part, 'input');
  // Every other row is named by the description already.
  const description = status === 'awaiting-approval' && argText(part, 'description');
  const touch = isTouchTranscript();
  const settled = status === 'success' || status === 'failed';
  return (
    <>
      {description && (
        <p data-testid="chat-bash-description" className="mb-1.5 text-meta/5.5 text-muted-foreground">
          {description}
        </p>
      )}
      {background ? (
        <BackgroundOutput toolCallId={part.toolCallId} command={command} launch={text} />
      ) : truncated ? (
        <ResultText
          part={part}
          lead={
            touch && (
              <>
                <span className="text-muted-foreground select-none">$ </span>
                {`${command}\n`}
              </>
            )
          }
          renderPreview={(output) => (
            <TerminalBody id={part.toolCallId} command={touch ? command : undefined} output={output} />
          )}
        />
      ) : (
        <TerminalBody
          id={part.toolCallId}
          command={command}
          output={text.trim() ? text : settled ? '(no output)' : ''}
        />
      )}
    </>
  );
}
