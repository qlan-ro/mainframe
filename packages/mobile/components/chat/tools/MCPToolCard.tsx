import { View } from 'react-native';
import { Text } from '../../ui/text';
import { Plug } from 'lucide-react-native';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { useFullToolResult } from './ToolResultExpand';
import { ToolResultImages } from './ToolResultImages';
import { StatusDot, resultImagesOf, useToolTheme, type ToolCallProps } from './shared';

interface Props extends ToolCallProps {
  toolName: string;
}

function parseToolName(toolName: string): { server: string; tool: string } {
  const m = toolName.match(/^mcp__(.+?)__(.+)$/);
  if (!m) return { server: 'mcp', tool: toolName };
  let server = m[1]!;
  if (server.startsWith('claude_ai_')) server = server.slice('claude_ai_'.length);
  server = server.charAt(0).toUpperCase() + server.slice(1);
  return { server, tool: m[2]! };
}

export function MCPToolCard({ toolName, toolCallId, args, result, isError }: Props) {
  const t = useToolTheme();
  const { server, tool } = parseToolName(toolName);
  const pending = result === undefined;
  const errored = !pending && (!!isError || (typeof result === 'object' && (result as { isError?: boolean })?.isError));
  const expandable = !pending && !errored;
  const verb = errored ? 'failed' : pending ? 'executing…' : 'executed';
  const { text: resultText, control } = useFullToolResult(toolCallId, result);
  const images = resultImagesOf(result);

  return (
    <CollapsibleToolCard
      variant="compact"
      disabled={!expandable}
      header={
        <>
          <Plug size={14} color={t.text3} />
          <Text className="font-mono text-[12.5px] text-mv-text-2 flex-1" numberOfLines={1}>
            {server} <Text className="text-mv-accent">{tool}</Text>
          </Text>
        </>
      }
      trailing={<StatusDot result={result} isError={isError} />}
      subHeader={
        <Text className="text-mv-13 text-mv-text-3" numberOfLines={1} style={{ paddingLeft: 21 }}>
          {verb}
        </Text>
      }
      copyText={expandable ? resultText || JSON.stringify(args, null, 2) : undefined}
    >
      {expandable ? (
        <View className="gap-2">
          <View>
            <Text className="text-mv-12 uppercase font-semibold tracking-wider text-mv-text-3">Arguments</Text>
            <Text className="font-mono text-[11px] text-mv-text-3">{JSON.stringify(args, null, 2)}</Text>
          </View>
          {resultText ? (
            <View>
              <Text className="text-mv-12 uppercase font-semibold tracking-wider text-mv-text-3">Result</Text>
              <Text className="font-mono text-[11px] text-mv-text">{resultText}</Text>
              {control}
            </View>
          ) : null}
          <ToolResultImages images={images} />
        </View>
      ) : undefined}
    </CollapsibleToolCard>
  );
}
