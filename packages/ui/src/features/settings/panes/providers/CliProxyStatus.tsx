import type { AdapterModel, ProviderConfig, ProviderConfigUpdate } from '@qlan-ro/mainframe-types';
import { PickerRow } from '../shared/PickerRow';
import { SettingRow } from '../shared/SettingRow';
import type { ProviderSaveErrors } from './use-provider-config';

const CLIPROXY_GROUP = 'CLIProxyAPI';
const AUTO = '__auto__';

/** The proxy speaks bare ids; `cliproxy/` is Mainframe's namespace for them. */
function bareId(id: string): string {
  const slash = id.indexOf('/');
  return slash === -1 ? id : id.slice(slash + 1);
}

interface CliProxyStatusProps {
  adapterId: string;
  models: AdapterModel[];
  config: ProviderConfig;
  errors: ProviderSaveErrors;
  onChange: (partial: ProviderConfigUpdate) => void;
}

/**
 * Detection comes from the adapter catalog, so this row can never disagree with the model picker:
 * the models are here exactly when the last probe reached the proxy.
 */
export function CliProxyStatus({ adapterId, models, config, errors, onChange }: CliProxyStatusProps) {
  const proxyModels = models.filter((m) => m.group === CLIPROXY_GROUP);
  const detected = proxyModels.length > 0;
  return (
    <>
      <SettingRow
        label={`More models from ${CLIPROXY_GROUP}`}
        testId={`settings-${adapterId}-cliproxy`}
        description={
          <>
            <span data-testid={`settings-${adapterId}-cliproxy-status`}>
              {detected
                ? proxyModels.length + (proxyModels.length === 1 ? ' model available' : ' models available')
                : 'Not detected'}
            </span>
            {detected ? (
              ', in their own part of the model menu.'
            ) : (
              <>
                . Start it with <code>brew services start cliproxyapi</code>. Set <code>MAINFRAME_CLIPROXY_CONFIG</code>{' '}
                if its config is somewhere else.
              </>
            )}
          </>
        }
      />
      {detected && (
        <PickerRow
          label="Background model"
          description="Writes summaries and does other background work in sessions with these models."
          prefix={`settings-${adapterId}-cliproxy-small-fast-model`}
          options={[
            { id: AUTO, label: 'Auto (fastest available)' },
            ...proxyModels.map((m) => ({ id: bareId(m.id), label: m.label })),
          ]}
          current={config.cliproxySmallFastModel ?? AUTO}
          error={errors.cliproxySmallFastModel}
          onSelect={(value) => onChange({ cliproxySmallFastModel: value === AUTO ? '' : value })}
        />
      )}
    </>
  );
}
