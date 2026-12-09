---
"@qlan-ro/mainframe-app-tauri": patch
---

The Codex context ring is accurate again when Codex omits the context window from a usage update. Mainframe's fallback windows now come from codex-cli 0.169.1. They add GPT-6.2 Sol and GPT-6.2 Astra and raise GPT-6.1 Sol to its 500K window. The ring's fallback uses the 95% usable share that Codex itself reports; the model picker still shows each model's full window.
