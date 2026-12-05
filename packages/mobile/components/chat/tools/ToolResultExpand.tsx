import type { ReactNode } from 'react';
import { Pressable } from 'react-native';
import type { ToolCallResult } from '@qlan-ro/mainframe-types';
import { Text } from '../../ui/text';
import { toolResultText } from '../../../lib/message-text';
import { toolResultKey, useToolResultsStore } from '../../../store/tool-results';
import { ToolResultChatProvider, useChatScopeId } from './chat-scope';

export { ToolResultChatProvider };

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const TONES = {
  plain: 'text-mv-12 text-mv-text-3',
  terminal: 'font-mono text-[11.5px] text-mv-term-cmt',
} as const;

interface FullToolResult {
  /** The full output once fetched, otherwise the (possibly truncated) result text. */
  text: string;
  /** "Show full output" / loading / unavailable / "Collapse" for a truncated result; null otherwise. */
  control: ReactNode;
}

/**
 * Cards show the result text the daemon sent; when it is a truncated preview
 * (`result.truncated`) this adds the on-demand full-output fetch. Older
 * daemons, or a chat the route cannot find, simply keep the preview: the
 * control degrades to "no longer available" on a failed fetch.
 */
export function useFullToolResult(
  toolCallId: string | undefined,
  result: unknown,
  tone: keyof typeof TONES = 'plain',
): FullToolResult {
  const chatId = useChatScopeId();
  const key = chatId && toolCallId ? toolResultKey(chatId, toolCallId) : '';
  const full = useToolResultsStore((state) => state.contents[key]);
  const status = useToolResultsStore((state) => state.status[key]);
  const preview = toolResultText(result);
  const truncated = (result as ToolCallResult | undefined)?.truncated === true;
  if (!truncated || !chatId || !toolCallId) return { text: preview, control: null };

  const { expand, collapse } = useToolResultsStore.getState();
  const className = TONES[tone];
  if (full !== undefined) {
    return {
      text: full,
      control: (
        <Pressable testID="mf-tool-result-collapse" onPress={() => collapse(chatId, toolCallId)} className="pt-1">
          <Text className={className}>Collapse</Text>
        </Pressable>
      ),
    };
  }
  if (status === 'error') {
    return {
      text: preview,
      control: (
        <Text testID="mf-tool-result-unavailable" className={`${className} pt-1`}>
          Full output no longer available
        </Text>
      ),
    };
  }
  const fullBytes = (result as ToolCallResult).fullBytes;
  const size = typeof fullBytes === 'number' ? ` · ${formatBytes(fullBytes)}` : '';
  return {
    text: preview,
    control: (
      <Pressable
        testID="mf-tool-result-expand"
        disabled={status === 'loading'}
        onPress={() => void expand(chatId, toolCallId)}
        className="pt-1"
      >
        <Text className={className}>{status === 'loading' ? 'Loading…' : `Show full output${size}`}</Text>
      </Pressable>
    ),
  };
}
