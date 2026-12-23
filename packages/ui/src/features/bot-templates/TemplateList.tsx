import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useAdapters } from '@/store/adapters';
import { describeModel } from '../projects/settings/bot-rows';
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

export function TemplateList({ status, templates, error, isOwner, onRetry, onCopy, onReplace }: TemplateListProps) {
  if (status === 'loading' && templates.length === 0)
    return (
      <p className="text-sm text-muted-foreground" role="status" data-testid="bot-templates-loading">
        Loading templates…
      </p>
    );
  if (status === 'error')
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm text-fail" role="alert" data-testid="bot-templates-error">
        {error}
        <Button size="xs" variant="outline" onClick={onRetry} data-testid="bot-templates-retry">
          Retry
        </Button>
      </p>
    );
  if (templates.length === 0)
    return (
      <p className="text-sm text-muted-foreground" data-testid="bot-templates-empty">
        {isOwner
          ? 'None yet. Open a bot’s menu above and choose Share as template.'
          : 'The owner hasn’t shared any yet.'}
      </p>
    );
  return (
    <div className="divide-y divide-border" data-testid="bot-templates-list">
      {templates.map((template) => (
        <TemplateRow key={template.id} template={template} isOwner={isOwner} onCopy={onCopy} onReplace={onReplace} />
      ))}
    </div>
  );
}

function TemplateRow({
  template,
  isOwner,
  onCopy,
  onReplace,
}: Pick<TemplateListProps, 'isOwner' | 'onCopy' | 'onReplace'> & { template: CloudBotTemplate }) {
  const { providerName, model } = describeModel(useAdapters(), template.adapterId, template.model);
  return (
    <SettingRow
      label={template.name}
      testId={`bot-template-row-${template.id}`}
      description={
        <>
          <span className="block truncate">{template.instructions || 'No instructions'}</span>
          <span className="block truncate">
            {providerName} · {model} · Version {template.revision}
          </span>
        </>
      }
    >
      <span className="flex items-center gap-1">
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
              Replace with one of my bots…
            </DropdownMenuItem>
          </RowMenu>
        )}
      </span>
    </SettingRow>
  );
}
