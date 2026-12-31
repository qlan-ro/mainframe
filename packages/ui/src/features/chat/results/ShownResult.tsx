/** What an assistant showed with `result_show`: before and after pictures, ranked findings or a chart. */
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { shownResult } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { ChangeResult } from './ChangeResult';
import { ChartResult } from './ChartResult';
import { FindingsResult } from './FindingsResult';

function Content({ part }: { part: ToolPart }) {
  const shown = shownResult(part);
  switch (shown?.kind) {
    case 'change':
      return <ChangeResult change={shown} id={part.toolCallId} />;
    case 'findings':
      return <FindingsResult shown={shown} id={part.toolCallId} />;
    case 'chart':
      return <ChartResult chart={shown} />;
    default:
      return null;
  }
}

/** As wide as the answers above it, from edge to edge. */
export function ShownResult({ part }: { part: ToolPart }) {
  return (
    <div
      data-testid={`shown-result-${part.toolCallId}`}
      data-activity-id={part.toolCallId}
      className="-ml-(--mf-tr-outset) w-[calc(100%+2*var(--mf-tr-outset))] min-w-0"
    >
      <Content part={part} />
    </div>
  );
}
