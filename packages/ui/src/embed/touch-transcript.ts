import './touch-gates.css';
import './touch-rows.css';
import './touch-content.css';

function revealFocusedGateField() {
  const field = document.activeElement;
  if (
    field instanceof HTMLElement &&
    field.matches('[data-chat-gate] :is([data-slot=questionnaire-input], textarea)')
  ) {
    requestAnimationFrame(() => {
      if (document.activeElement === field) field.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
  }
}

export function installTouchTranscript() {
  document.documentElement.dataset.transcriptDensity = 'touch';
  window.visualViewport?.addEventListener('resize', revealFocusedGateField);
}
