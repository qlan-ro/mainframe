import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { IssueMenus, TeammateChanged, type IssueMenusProps } from './IssueMenus';

type TextField = 'title' | 'description';

interface IssueFieldsFormProps extends Omit<IssueMenusProps, 'disabled'> {
  byline: string;
  title: string;
  description: string;
  saving: boolean;
  saveError: string;
  changed: boolean;
  onTextChange: (field: TextField, value: string) => void;
  onCancel: () => void;
  /** Answers whether the text is settled, so its field can close. */
  onSave: () => Promise<boolean>;
}

export function IssueFieldsForm({ byline, saveError, onTextChange, onCancel, onSave, ...props }: IssueFieldsFormProps) {
  const { title, changed, saving, notes } = props;
  const [editing, setEditing] = useState<TextField>();
  const actionsUnder = editing ?? (changed ? 'description' : undefined);
  const text = (field: TextField) => (
    <EditableText
      field={field}
      value={props[field]}
      editing={editing === field}
      disabled={saving}
      onEdit={() => setEditing(field)}
      onChange={(value) => onTextChange(field, value)}
    />
  );
  const under = (field: TextField) => (
    <>
      {notes.includes(field) && <TeammateChanged />}
      {actionsUnder === field && (
        <SaveActions
          error={saveError}
          saving={saving}
          blocked={!changed ? 'Nothing changed' : title.trim() ? undefined : 'The task needs a title'}
          onCancel={() => {
            onCancel();
            setEditing(undefined);
          }}
          onSave={() => void onSave().then((settled) => settled && setEditing(undefined))}
        />
      )}
    </>
  );
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <DialogDescription className="pr-8 wrap-anywhere">{byline}</DialogDescription>
        <DialogTitle className="leading-snug">{text('title')}</DialogTitle>
        {under('title')}
      </div>
      <IssueMenus {...props} disabled={saving || changed} />
      <div className="text-sm">
        {text('description')}
        {under('description')}
      </div>
    </div>
  );
}

interface EditableTextProps {
  field: TextField;
  value: string;
  editing: boolean;
  disabled: boolean;
  onEdit: () => void;
  onChange: (value: string) => void;
}

function EditableText({ field, value, editing, disabled, onEdit, onChange }: EditableTextProps) {
  const Field = field === 'title' ? Input : Textarea;
  if (editing)
    return (
      <Field
        autoFocus
        aria-label={field === 'title' ? 'Title' : 'Description'}
        value={value}
        disabled={disabled}
        data-testid={'cloud-issues-edit-' + field}
        onFocus={(e) => e.target.setSelectionRange(value.length, value.length)}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  return (
    <button
      type="button"
      data-testid={'cloud-issues-read-' + field}
      disabled={disabled}
      className={cn(
        'group -mx-2 flex w-[calc(100%+1rem)] items-start gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-muted focus-visible:bg-muted focus-visible:focus-line-inset',
        !value && 'text-muted-foreground',
      )}
      onClick={onEdit}
    >
      <span className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">{value || `Add ${field}`}</span>
      <Pencil
        aria-hidden
        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </button>
  );
}

interface SaveActionsProps {
  error: string;
  saving: boolean;
  blocked?: string;
  onCancel: () => void;
  onSave: () => void;
}

function SaveActions({ error, saving, blocked, onCancel, onSave }: SaveActionsProps) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-end gap-2 font-normal">
      {error && (
        <div data-testid="cloud-issues-edit-error" className="mr-auto">
          <FieldMessage error={error} />
        </div>
      )}
      <Button data-testid="cloud-issues-edit-cancel" size="sm" variant="outline" disabled={saving} onClick={onCancel}>
        Cancel
      </Button>
      <Button size="sm" busy={saving} disabledReason={blocked} onClick={onSave} data-testid="cloud-issues-edit-save">
        {error ? 'Try again' : 'Save'}
      </Button>
    </div>
  );
}
