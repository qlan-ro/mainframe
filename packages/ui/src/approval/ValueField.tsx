import { useId, useState, type Ref } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function useFilled() {
  const [filled, setFilled] = useState(false);
  return { filled, onFill: setFilled };
}

interface Props {
  ref: Ref<HTMLInputElement>;
  voice: boolean;
  /** Other programs can read a value that goes into a file. */
  inFile: boolean;
  disabled: boolean;
  onFill: (filled: boolean) => void;
}

/** The value stays in the field and never enters React state. Return does not approve. */
export function ValueField({ ref, voice, inFile, disabled, onFill }: Props) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{voice ? 'OpenAI key' : 'Value'}</Label>
      <Input
        ref={ref}
        id={id}
        type="password"
        className="text-sm"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={voice ? 'sk-…' : 'Password, token or key'}
        disabled={disabled}
        aria-describedby={`${id}-help`}
        data-testid="approval-value"
        onInput={(event) => onFill(event.currentTarget.value.trim() !== '')}
      />
      <p id={`${id}-help`} className="text-meta text-muted-foreground">
        Mainframe adds it to the requests itself.{!inFile && ' No agent sees it.'}
      </p>
    </div>
  );
}
