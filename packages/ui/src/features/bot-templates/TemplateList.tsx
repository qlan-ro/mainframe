import { ReplaceIcon } from 'lucide-react';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { firstLine } from '../projects/settings/bot-rows';
import { SettingGroup } from '../settings/panes/shared/SettingGroup';
import { RowMenu, SettingRow } from '../settings/panes/shared/SettingRow';

interface TemplateListProps {
  status: 'loading' | 'ready' | 'error';
  templates: readonly CloudBotTemplate[];
  error: string;
  isOwner: boolean;
  onRetry: () => void;
  onCopy: (template: CloudBotTemplate) => void;
  onReplace: (template: CloudBotTemplate) => void;
}

/** The project's templates. Nothing while there are none. */
export function TemplateList({ status, templates, error, isOwner, onRetry, onCopy, onReplace }: TemplateListProps) {
  if (status !== 'error' && !templates.length) return null;
  return (
    <SettingGroup title="Templates">
      {status === 'error' && (
        <p
          className="flex flex-wrap items-center gap-2 px-0.5 py-3 text-sm text-fail"
          role="alert"
          data-testid="bot-templates-error"
        >
          {error}
          <Button size="xs" variant="outline" onClick={onRetry} data-testid="bot-templates-retry">
            Retry
          </Button>
        </p>
      )}
      {templates.map((template) => (
        <TemplateRow key={template.id} template={template} isOwner={isOwner} onCopy={onCopy} onReplace={onReplace} />
      ))}
    </SettingGroup>
  );
}

function TemplateRow({
  template,
  isOwner,
  onCopy,
  onReplace,
}: Pick<TemplateListProps, 'isOwner' | 'onCopy' | 'onReplace'> & { template: CloudBotTemplate }) {
  return (
    <SettingRow
      label={template.name}
      testId={`bot-template-row-${template.id}`}
      description={<FadeLabel className="block">{firstLine(template.instructions)}</FadeLabel>}
    >
      <Button
        size="xs"
        variant="outline"
        onClick={() => onCopy(template)}
        data-testid={`bot-template-copy-${template.id}`}
      >
        Create bot
      </Button>
      {isOwner && (
        <RowMenu label={`More for ${template.name}`} testId={`bot-template-menu-${template.id}`}>
          <DropdownMenuItem data-testid={`bot-template-replace-${template.id}`} onSelect={() => onReplace(template)}>
            <ReplaceIcon />
            Replace with one of my bots…
          </DropdownMenuItem>
        </RowMenu>
      )}
    </SettingRow>
  );
}
