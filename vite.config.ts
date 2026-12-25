import { defineConfig } from 'vite-plus'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import svgr from 'vite-plugin-svgr'

const packageJson = JSON.parse(readFileSync('./package.json', 'utf-8')) as {
  dependencies: Record<string, string>
  peerDependencies: Record<string, string>
}

const externalPackages = [
  ...Object.keys(packageJson.dependencies),
  ...Object.keys(packageJson.peerDependencies),
  /@lexical\/react\/.*/,
  'react/jsx-runtime',
  'react/jsx-dev-runtime'
]

export default defineConfig({
  pack: {
    entry: ['src/index.ts'],
    outDir: 'dist',
    clean: false,
    fixedExtension: false,
    // Inlining MDAST types breaks type predicates that depend on module augmentation.
    deps: { neverBundle: ['mdast', 'unist', 'micromark-util-types', '@types/mdast', '@types/unist'] },
    dts: { generator: 'tsgo', dtsOnly: true }
  },
  fmt: { printWidth: 140, semi: false, singleQuote: true, trailingComma: 'none' },
  lint: {
    plugins: ['typescript', 'react', 'import', 'oxc', 'unicorn'],
    options: { typeAware: true },
    categories: { correctness: 'error', suspicious: 'warn', perf: 'warn' },
    overrides: [
      {
        files: ['src/examples/**'],
        rules: {
          'no-console': 'off',
          'react/no-unstable-nested-components': ['warn', { allowAsProps: true }]
        }
      }
    ],
    rules: {
      // Lexical uses double underscores for node fields and a leading underscore for internal editor references.
      'no-underscore-dangle': 'off',
      'import/no-unassigned-import': ['warn', { allow: ['**/*.css', '@testing-library/jest-dom/vitest'] }],
      // A spread creates a private copy and works in runtimes without Array.prototype.toSorted.
      'unicorn/no-array-sort': ['warn', { allowAfterSpread: true }],
      'react/jsx-no-comment-textnodes': 'error',
      'react/jsx-no-target-blank': 'error',
      'react/no-unescaped-entities': 'error',
      'react/no-unknown-property': 'error',
      'react/react-in-jsx-scope': 'error',
      'react/require-render-return': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'prefer-rest-params': 'error',
      'prefer-spread': 'error',
      'no-case-declarations': 'error',
      'no-empty': 'error',
      'no-fallthrough': 'error',
      'no-inner-declarations': 'error',
      'no-prototype-builtins': 'error',
      'no-regex-spaces': 'error',
      'typescript/ban-ts-comment': 'error',
      'typescript/no-confusing-void-expression': 'error',
      'typescript/no-dynamic-delete': 'error',
      'typescript/no-empty-object-type': 'error',
      'typescript/no-extraneous-class': 'error',
      'typescript/no-invalid-void-type': 'error',
      'typescript/no-mixed-enums': 'error',
      'typescript/no-namespace': 'error',
      'typescript/no-non-null-asserted-nullish-coalescing': 'error',
      'typescript/no-require-imports': 'error',
      'typescript/no-unnecessary-boolean-literal-compare': 'error',
      'typescript/no-unnecessary-template-expression': 'error',
      'typescript/no-unnecessary-type-arguments': 'error',
      'typescript/no-unnecessary-type-constraint': 'error',
      'typescript/no-unnecessary-type-conversion': 'error',
      'typescript/no-unnecessary-type-parameters': 'error',
      'typescript/no-unsafe-enum-comparison': 'error',
      'typescript/no-unsafe-function-type': 'error',
      'typescript/only-throw-error': 'error',
      'typescript/prefer-literal-enum-member': 'error',
      'typescript/prefer-promise-reject-errors': 'error',
      'typescript/prefer-reduce-type-parameter': 'error',
      'typescript/prefer-return-this-type': 'error',
      'typescript/related-getter-setter-pairs': 'error',
      'typescript/require-await': 'error',
      'typescript/restrict-plus-operands': 'error',
      'typescript/return-await': 'error',
      'typescript/unified-signatures': 'error',
      'typescript/use-unknown-in-catch-callback-variable': 'error',
      'typescript/adjacent-overload-signatures': 'error',
      'typescript/array-type': 'error',
      'typescript/ban-tslint-comment': 'error',
      'typescript/class-literal-property-style': 'error',
      'typescript/consistent-generic-constructors': 'error',
      'typescript/consistent-indexed-object-style': 'error',
      'typescript/consistent-type-assertions': 'error',
      'typescript/consistent-type-definitions': 'error',
      'typescript/dot-notation': 'error',
      'typescript/no-confusing-non-null-assertion': 'error',
      'typescript/no-inferrable-types': 'error',
      'typescript/non-nullable-type-assertion-style': 'error',
      'typescript/prefer-find': 'error',
      'typescript/prefer-for-of': 'error',
      'typescript/prefer-function-type': 'error',
      'typescript/prefer-includes': 'error',
      'typescript/prefer-nullish-coalescing': 'error',
      'typescript/prefer-optional-chain': 'error',
      'typescript/prefer-regexp-exec': 'error',
      'typescript/prefer-string-starts-ends-with': 'error',
      'react/hooks': 'error',
      'no-useless-constructor': 'error',
      'no-array-constructor': 'error',
      'no-empty-function': 'error',
      'react/rules-of-hooks': 'error',
      'react/exhaustive-deps': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'typescript/no-floating-promises': 'error',
      'typescript/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      'typescript/no-unsafe-argument': 'error',
      'typescript/no-unsafe-assignment': 'error',
      'typescript/no-unsafe-call': 'error',
      'typescript/no-unsafe-member-access': 'error',
      'typescript/no-unnecessary-condition': 'error',
      'react/refs': 'warn',
      'react/static-components': 'warn',
      'react/set-state-in-effect': 'warn',
      'typescript/restrict-template-expressions': 'off',
      'typescript/no-unnecessary-type-assertion': 'off',
      'typescript/no-useless-default-assignment': 'off',
      'typescript/no-deprecated': 'error'
    }
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    react(),
    svgr({
      svgrOptions: {
        svgo: true,
        replaceAttrValues: { black: 'currentColor' }
      }
    })
  ],
  server: {
    proxy: {
      '/uploads': 'http://localhost:65432'
    }
  },
  build: {
    minify: 'oxc',
    cssMinify: false,
    lib: {
      entry: 'src/index.ts',
      cssFileName: 'style',
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`
    },
    rolldownOptions: {
      output: {
        exports: 'named',
        preserveModules: true,
        preserveModulesRoot: 'src'
      },
      external: externalPackages
    }
  },
  test: {
    include: ['src/test/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts']
  },
  css: {
    modules: {
      scopeBehaviour: 'local',
      localsConvention: 'camelCaseOnly'
    }
  }
})
