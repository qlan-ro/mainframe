import { Quote } from 'lucide-react-native';
import { FadingName } from '../../ui/fading-name';
import { useTrayTheme } from '../activity/ComposerTray';
import { BoxLine } from './BoxLine';

/** The text the next send will quote, atop the message box. */
export function QuotePill({ quote, onDismiss }: { quote: string; onDismiss: () => void }) {
  const t = useTrayTheme();
  return (
    <BoxLine
      testID="composer-quote-pill"
      icon={Quote}
      closeLabel="Remove quote"
      closeTestID="composer-cancel-quote"
      onClose={onDismiss}
    >
      <FadingName fill surface="card" style={{ color: t.text3, fontSize: 15 }}>
        {quote.replace(/\s+/g, ' ')}
      </FadingName>
    </BoxLine>
  );
}
