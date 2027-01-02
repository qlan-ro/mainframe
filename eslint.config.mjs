import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const clientCoreRoot = fileURLToPath(new URL('./packages/client-core', import.meta.url));
const platformPackage =
  /^(?:react(?:-[^/]+)?|preact|expo(?:-[^/]+)?|@(?:react-native|react-native-community|react-navigation|expo|assistant-ui|tauri-apps|radix-ui)\/[^/]+|@qlan-ro\/mainframe-(?:ui|mobile|app-tauri)|@)(?:\/|$)/;

const platformImports = {
  meta: {
    messages: {
      platform: 'Keep platform adapters in the consuming app.',
      computed: 'Use a literal module specifier in client-core.',
    },
  },
  create(context) {
    function check(source) {
      if (!source) return;
      const specifier =
        source.type === 'TemplateLiteral' && source.expressions.length === 0
          ? source.quasis[0].value.cooked
          : source.value;
      if (typeof specifier !== 'string') {
        context.report({ node: source, messageId: 'computed' });
        return;
      }
      const relativePath = /^(?:\.\.?)(?:\/|$)/.test(specifier);
      const escapesPackage =
        relativePath && relative(clientCoreRoot, resolve(dirname(context.filename), specifier)).split(sep)[0] === '..';
      if (platformPackage.test(specifier) || escapesPackage || isAbsolute(specifier)) {
        context.report({ node: source, messageId: 'platform' });
      }
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSExternalModuleReference: (node) => check(node.expression),
      TSImportType: (node) => check(node.source),
      "CallExpression[callee.name='require']": (node) => check(node.arguments[0]),
    };
  },
};

const shellImports = {
  regex: '^@tauri-apps/|(^|/)host/(tauri|electron|detect)|(^|/)lib/tauri(/|$)',
  message: 'Ask the shell through `@/lib/host`. Add the ability to HostBridge when it is missing.',
};
const approvalImports = {
  regex: '(^|/)host/approval-window(\\.ts)?$',
  message: 'Only the approval window may ask for this.',
};
const mainWindowImports = {
  regex: '(^|/)lib/host(?!/approval-window(\\.ts)?$)',
  message: 'The approval window never sees the main bridge. Use `@/lib/host/approval-window`.',
};
const shellGlobals = {
  selector: ':matches(Identifier[name=/^(__TAURI|mainframeShell$)/], Literal[value=/__TAURI|^mainframeShell$/])',
  message: shellImports.message,
};
/** `no-restricted-imports` leaves out `import()`. */
const onlyThroughHost = (...patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
  'no-restricted-syntax': [
    'error',
    shellGlobals,
    ...patterns.map(({ regex, message }) => ({
      selector: `ImportExpression[source.value=/${regex.replaceAll('/', '\\/')}/]`,
      message,
    })),
  ],
});

export default defineConfig(
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['packages/client-core/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    plugins: { 'client-core': { rules: { 'platform-imports': platformImports } } },
    rules: {
      'client-core/platform-imports': 'error',
    },
  },
  {
    // Rules of Hooks plus the React Compiler diagnostics.
    files: ['packages/ui/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    rules: {
      // Pre-existing findings, kept visible as warnings rather than cleared by
      // a sweeping rewrite. The compiler skips a function that breaks refs,
      // immutability, globals or preserve-manual-memoization (no miscompile);
      // set-state-in-effect is a render-cost hint, and static-components fires
      // on registry lookups (`resolveToolCard`, `tokenIcon`) that are stable.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/globals': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
  {
    files: ['packages/ui/src/**/*.{ts,tsx}'],
    ignores: ['packages/ui/src/lib/host/**', '**/__tests__/**'],
    rules: onlyThroughHost(shellImports, approvalImports),
  },
  {
    files: ['packages/ui/src/approval/**/*.{ts,tsx}'],
    ignores: ['**/__tests__/**'],
    rules: onlyThroughHost(shellImports, mainWindowImports),
  },
  {
    // `purity` stays an error everywhere else: the build compiler does not
    // check it, and a render-time `Date.now()` gets cached (use `useNow`).
    // These two read it inside a useMemo whose compiled key matches the
    // manual deps; another branch is rewriting both files.
    files: [
      'packages/ui/src/features/sessions/SessionSidebar.tsx',
      'packages/ui/src/features/chat/messages/compact/CompactTranscript.tsx',
    ],
    rules: { 'react-hooks/purity': 'warn' },
  },
  { ignores: ['**/dist/**', '**/out/**', '**/node_modules/**', '**/resources/daemon.cjs'] },
  eslintConfigPrettier,
);
