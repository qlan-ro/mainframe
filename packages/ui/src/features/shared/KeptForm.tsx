import { Fragment, useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import {
  closeForm,
  closeFromInside,
  dropForms,
  KeptFormId,
  openForm,
  replaceForm,
  useKeptForms,
  useKeptOutlet,
} from './kept-forms';

interface Props {
  /** Names the item it edits, so another one opened meanwhile leaves its text alone. */
  id?: string;
  open: boolean;
  /** Reopen was pressed. */
  onOpen: () => void;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}

function Form({ id }: { id: string }) {
  const kept = useKeptForms((s) => s[id]);
  if (!kept) return null;
  return (
    <KeptFormId value={id}>
      <Fragment key={kept.turn}>{kept.form}</Fragment>
    </KeptFormId>
  );
}

/** A form its notice can reopen with everything typed. Forms close through `useUnsavedForm`. */
export function KeptForm({ id: item, open, onOpen, onClose, children }: Props) {
  const own = useId();
  const id = item ?? own;
  const last = useRef(id);
  const outlet = useKeptOutlet((s) => s.mounted);
  useLayoutEffect(() => {
    if (open && last.current !== id) replaceForm(last.current);
    last.current = id;
    if (open) openForm(id, { form: children(() => closeFromInside(id)), onOpen, onClose });
    else closeForm(id);
  });
  useEffect(() => () => closeForm(id), [id]);
  return outlet ? null : <Form id={id} />;
}

export function KeptFormsOutlet() {
  const ids = useKeptForms((s) =>
    Object.keys(s)
      .filter((id) => s[id])
      .join(' '),
  );
  useLayoutEffect(() => {
    useKeptOutlet.setState({ mounted: true });
    return () => {
      useKeptOutlet.setState({ mounted: false });
      dropForms();
    };
  }, []);
  return ids
    .split(' ')
    .filter(Boolean)
    .map((id) => <Form key={id} id={id} />);
}
