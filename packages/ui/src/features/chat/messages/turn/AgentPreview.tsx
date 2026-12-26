import { useRowOpen } from './use-row-open';
export function AgentPreview({ rowKey, failed, text }: { rowKey: string; failed: boolean; text?: string }) {
  const { open } = useRowOpen(rowKey, failed);
  if (open || !text) return null;
  return <div className="truncate pl-6 text-[12px] text-muted-foreground">{text.slice(0, 300)}</div>;
}
