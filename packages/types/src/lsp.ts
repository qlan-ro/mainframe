/** Per-language LSP availability status for a project. */
export interface LspLanguageStatus {
  id: string;
  installed: boolean;
  active: boolean;
}
