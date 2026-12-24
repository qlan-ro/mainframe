import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyStoredTheme, applyStoredScale } from '../store/theme';
import { keepUnsavedEdits } from '../store/unsaved-edits';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getHost, HostProvider } from '../lib/host';
import { createHttpGateway } from '../features/automations/data/http-gateway';
import { useAutomationsStore } from '../features/automations/data/use-automations-store';
import { App } from './App';

applyStoredTheme();
applyStoredScale();
keepUnsavedEdits();
useAutomationsStore.getState().setGateway(createHttpGateway());

const host = getHost();
host.init?.();

const root = document.getElementById('root');
if (!root) throw new Error('root element not found');

createRoot(root).render(
  <StrictMode>
    <HostProvider host={host}>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </HostProvider>
  </StrictMode>,
);
