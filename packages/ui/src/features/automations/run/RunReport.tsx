import remarkGfm from 'remark-gfm';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/section-header';
import { MarkdownBody } from '@/features/chat/parts/markdown-text';

const PLUGINS = [remarkGfm];

interface Props {
  stepId: string;
  text: string;
  onChange?: (stepId: string) => void;
}

export function RunReport({ stepId, text, onChange }: Props) {
  return (
    <div className="max-w-[620px]">
      <div data-testid="automations-run-report" className="mf-prose mf-tr-answer min-w-0 wrap-anywhere">
        <MarkdownBody text={text} remarkPlugins={PLUGINS} />
      </div>
      {onChange && (
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3 text-body text-muted-foreground">
          Not what you wanted?
          <Button variant="outline" data-testid="automations-run-change" onClick={() => onChange(stepId)}>
            Change the request
          </Button>
        </div>
      )}
      <SectionHeader className="mt-5 px-0">Steps</SectionHeader>
    </div>
  );
}
