import { FileText } from 'lucide-react-native';
import { useToolTheme } from './shared';

/** Plain accent-colored file icon (VEditCard/VToolCard spec — no per-extension badge). */
export function FileTypeIcon(_props: { filePath: string }) {
  const t = useToolTheme();
  return <FileText size={14} color={t.accent} />;
}
