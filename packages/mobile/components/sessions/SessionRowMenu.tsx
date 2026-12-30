import { Archive, FileText, Pin, PinOff, PlayCircle } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { togglePin } from '../../lib/archive-session';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import type { SessionRowVM } from '../SessionRow';
import { Menu } from '../ui/menu';
import { SessionPeekCard } from './SessionPeekCard';

interface Props {
  /** The held row. */
  session?: SessionRowVM;
  onClose: () => void;
  onOpen: (id: string) => void;
  onRename?: (id: string) => void;
  onOpenSandbox: (id: string) => void;
  onArchive: (id: string, close: () => void) => void;
  testID: string;
}

/** The held session on top, with what it says or asks, and what can be done with it below. */
export function SessionRowMenu({ session, onClose, onOpen, onRename, onOpenSandbox, onArchive, testID }: Props) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  const MenuPin = session?.pinned ? PinOff : Pin;
  const icon = { size: 18, color: t.text3 };
  const kept = session && !session.temporary;
  return (
    <Menu
      testID={testID}
      visible={session !== undefined}
      onClose={onClose}
      card={
        session && (
          <SessionPeekCard
            session={session}
            onOpen={() => {
              onClose();
              onOpen(session.id);
            }}
          />
        )
      }
      rows={
        session
          ? [
              ...(kept
                ? [
                    {
                      label: session.pinned ? 'Unpin' : 'Pin',
                      icon: <MenuPin {...icon} />,
                      onPress: () => togglePin(session.id),
                    },
                  ]
                : []),
              ...(kept && onRename
                ? [{ label: 'Rename', icon: <FileText {...icon} />, onPress: () => onRename(session.id) }]
                : []),
              {
                label: 'Open in sandbox',
                icon: <PlayCircle {...icon} />,
                onPress: () => onOpenSandbox(session.id),
              },
              { label: '', sep: true },
              {
                label: kept ? 'Archive' : 'Discard',
                danger: !kept,
                icon: <Archive size={18} color={kept ? t.text3 : t.red} />,
                onPress: () => onArchive(session.id, () => {}),
              },
            ]
          : []
      }
    />
  );
}
