import { useEffect, useState } from 'react';
import { Sheet, SheetTitle } from '../../ui/sheet';
import { SheetBackButton } from './SheetBackButton';
import { ModelSheetBody, MoreModels } from './ModelSheet';
import { PermissionSheetBody } from './PermissionSheet';
import { FeaturesSheetBody } from './FeaturesSheet';
import type { ComposerConfig } from './useComposerConfig';

export type ComposerSheetView = 'model' | 'more' | 'perm' | 'features';

interface ComposerSheetsProps {
  config: ComposerConfig;
  active: ComposerSheetView | null;
  onClose: () => void;
  testID?: string;
}

const TITLES: Record<ComposerSheetView, string> = {
  model: 'Select model',
  more: 'More models',
  features: 'Features',
  perm: 'Permission mode',
};

export function ComposerSheets({ config, active, onClose, testID = 'composer-sheet' }: ComposerSheetsProps) {
  const [view, setView] = useState<ComposerSheetView>('model');

  const [browsingId, setBrowsingId] = useState<string>();

  useEffect(() => {
    if (active) setView(active);
  }, [active]);
  useEffect(() => setBrowsingId(undefined), [active, config.resolvedAdapterId]);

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
        <ModelSheetBody
          config={config}
          onNavigate={setView}
          browsingId={browsingId}
          onBrowse={setBrowsingId}
          testID={`${testID}-model`}
        />
      ) : view === 'more' ? (
        <MoreModels config={config} browsingId={browsingId} onDone={back} testID={`${testID}-model`} />
      ) : view === 'features' ? (
        <FeaturesSheetBody config={config} testID={`${testID}-features`} />
      ) : (
        <PermissionSheetBody config={config} testID={`${testID}-perm`} />
      )}
    </Sheet>
  );
}
