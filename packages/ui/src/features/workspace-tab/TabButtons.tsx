import type { ComponentProps, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

interface ToolProps extends Omit<ComponentProps<typeof Button>, 'children' | 'size' | 'variant'> {
  icon: LucideIcon;
  label: string;
  testId: string;
  hint?: ReactNode;
  /** The word stands beside the icon. */
  worded?: boolean;
  on?: boolean;
}

/** One button in the bar of a workspace tab. */
export function TabTool({ icon: Icon, label, testId, hint, worded, on, className, ...props }: ToolProps) {
  return (
    <Hint label={hint ?? label}>
      <Button
        {...props}
        variant="ghost"
        size={worded ? 'xs' : 'icon-xs'}
        data-testid={testId}
        aria-label={label}
        aria-pressed={on}
        className={cn(
          'font-normal text-ink-secondary aria-disabled:not-aria-busy:bg-transparent!',
          on && 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
          className,
        )}
      >
        <Icon className="size-3.5" aria-hidden />
        {worded && <span className="@max-[22rem]/tab-bar:hidden">{label}</span>}
      </Button>
    </Hint>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { id: T; label: string; testId: string }[];
}

/** One of a few, without a box around them: the chosen one is grey, as the open tab is. */
export function TabChoice<T extends string>({ label, value, onChange, options }: ChoiceProps<T>) {
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      className="shrink-0 gap-0.5"
    >
      {options.map(({ id, label: word, testId }) => (
        <ToggleGroupItem
          key={id}
          value={id}
          data-testid={testId}
          className="h-6 min-w-0 rounded-md px-2 text-xs font-normal text-ink-secondary data-[state=on]:bg-foreground/8 data-[state=on]:font-medium data-[state=on]:text-foreground"
        >
          {word}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Preview and Source, which come first in every tab that has both. */
export function ViewChoice(props: {
  value: 'preview' | 'source';
  onChange: (value: 'preview' | 'source') => void;
  testId: string;
}) {
  return (
    <TabChoice
      label="View"
      value={props.value}
      onChange={props.onChange}
      options={[
        { id: 'preview', label: 'Preview', testId: `${props.testId}-preview-toggle` },
        { id: 'source', label: 'Source', testId: `${props.testId}-source-toggle` },
      ]}
    />
  );
}
