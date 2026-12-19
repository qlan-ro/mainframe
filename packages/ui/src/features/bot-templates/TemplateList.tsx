import { CopyPlusIcon, RefreshCwIcon } from 'lucide-react';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DELEGATION_LABELS, formatProviderSummary } from './helpers';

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
  if (status === 'loading' && templates.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" role="status" data-testid="bot-templates-loading">
        Loading project templates…
      </p>
    );
  }
  if (status === 'error') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/40 p-3">
        <p className="text-sm text-destructive" role="alert" data-testid="bot-templates-error">
          {error}
        </p>
        <Button type="button" size="sm" variant="secondary" onClick={onRetry} data-testid="bot-templates-retry">
          Retry
        </Button>
      </div>
    );
  }
  if (templates.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="bot-templates-empty">
        {isOwner
          ? 'No shared templates yet. Share a reviewed private specialist so members can create their own private bots.'
          : 'No project templates have been shared yet.'}
      </p>
    );
  }
  return (
    <ul className="grid gap-2" data-testid="bot-templates-list">
      {templates.map((template) => (
        <TemplateRow key={template.id} template={template} isOwner={isOwner} onCopy={onCopy} onReplace={onReplace} />
      ))}
    </ul>
  );
}

function TemplateRow({
  template,
  isOwner,
  onCopy,
  onReplace,
}: {
  template: CloudBotTemplate;
  isOwner: boolean;
  onCopy: (template: CloudBotTemplate) => void;
  onReplace: (template: CloudBotTemplate) => void;
}) {
  return (
    <li
      className="flex flex-col gap-2 rounded-md border border-border p-3"
      data-testid={`bot-template-row-${template.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-medium text-sm">{template.name}</span>
            <Badge variant="secondary">v{template.revision}</Badge>
            <Badge variant="outline">{DELEGATION_LABELS[template.delegation]}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">{formatProviderSummary(template.adapterId, template.model)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isOwner && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onReplace(template)}
              data-testid={`bot-template-replace-${template.id}`}
            >
              <RefreshCwIcon />
              Replace…
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => onCopy(template)}
            data-testid={`bot-template-copy-${template.id}`}
          >
            <CopyPlusIcon />
            Create bot
          </Button>
        </div>
      </div>
      {template.instructions ? (
        <p className="line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">{template.instructions}</p>
      ) : (
        <p className="text-xs italic text-muted-foreground">No instructions.</p>
      )}
      {template.skills.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {template.skills.map((skill) => (
            <Badge key={skill} variant="outline" className="text-xs font-normal">
              {skill}
            </Badge>
          ))}
        </div>
      )}
    </li>
  );
}
