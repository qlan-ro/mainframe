import { useEffect, useState } from 'react';
import { Sheet, SheetTitle } from '../../ui/sheet';
import { SheetBackButton } from './SheetBackButton';
import { ModelSheetBody } from './ModelSheet';
import { PermissionSheetBody } from './PermissionSheet';
import { FeaturesSheetBody } from './FeaturesSheet';
import type { ComposerConfig } from './useComposerConfig';

export type ComposerSheetView = 'model' | 'perm' | 'features';

interface ComposerSheetsProps {
  config: ComposerConfig;
  active: ComposerSheetView | null;
  onClose: () => void;
  testID?: string;
}

const TITLES: Record<ComposerSheetView, string> = {
  model: 'Select model',
  features: 'Features',
  perm: 'Permission mode',
};

export function ComposerSheets({ config, active, onClose, testID = 'composer-sheet' }: ComposerSheetsProps) {
  const [view, setView] = useState<ComposerSheetView>('model');

  useEffect(() => {
    if (active) setView(active);
  }, [active]);

  const back = () => setView('model');
  const header =
    view === 'model' ? (
      <SheetTitle title={TITLES.model} onClose={onClose} testID={`${testID}-model-title`} />
    ) : (
      <SheetTitle
        title={TITLES[view]}
        action={<SheetBackButton onPress={back} testID={`${testID}-${view}-back`} />}
        testID={`${testID}-${view}-title`}
      />
    );

  return (
    <Sheet visible={active !== null} onClose={onClose} scroll contentKey={view} header={header} testID={testID}>
      {view === 'model' ? (
        <ModelSheetBody config={config} onNavigate={setView} testID={`${testID}-model`} />
      ) : view === 'features' ? (
        <FeaturesSheetBody config={config} testID={`${testID}-features`} />
      ) : (
        <PermissionSheetBody config={config} testID={`${testID}-perm`} />
      )}
    </Sheet>
  );
}
