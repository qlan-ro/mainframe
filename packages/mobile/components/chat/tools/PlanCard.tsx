import { ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { FileText } from 'lucide-react-native';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { toolResultText } from '../../../lib/message-text';
import { StatusDot, useToolTheme, type ToolCallProps } from './shared';

export function PlanCard({ args, result, isError }: ToolCallProps) {
  const t = useToolTheme();
  const resultText = toolResultText(result);

  return (
    <CollapsibleToolCard
      variant="compact"
      disabled={!resultText}
      hideToggle
      header={
        <>
          <FileText size={14} color={t.text3} />
          <Text className="flex-1 text-mv-text-2 text-xs">Updated plan</Text>
        </>
      }
      trailing={<StatusDot result={result} isError={isError} />}
    >
      {resultText ? (
        <ScrollView style={{ maxHeight: 200 }}>
          <Text className="text-mv-text-3 text-xs font-mono">{resultText}</Text>
        </ScrollView>
      ) : null}
    </CollapsibleToolCard>
  );
}
