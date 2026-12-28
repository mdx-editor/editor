import { globSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import * as ts from 'typescript/ast'
import { API } from 'typescript/sync'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const declared = new Set(Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies }))
using api = new API()

// Resolution alone accepts undeclared packages hoisted by a consumer or a workspace.
for (const file of globSync('src/**/*.{ts,tsx}')) {
  using lease = api.createSourceFileFromFile(file)
  function visit(node) {
    if (ts.isRegularExpressionLiteral(node) && /\(\?<[=!]/.test(node.text)) {
      console.error(`${file} uses regex lookbehind, which prevents Safari before 16.4 from loading the module`)
      process.exitCode = 1
    }
    const specifier =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.text === 'require')
          ? node.arguments[0]
          : undefined
    if (specifier && (ts.isStringLiteral(specifier) || ts.isNoSubstitutionTemplateLiteral(specifier))) {
      const id = specifier.text
      const name = id
        .split('/')
        .slice(0, id.startsWith('@') ? 2 : 1)
        .join('/')
      const types = '@types/' + name.replace(/^@/, '').replace('/', '__')
      if (!id.startsWith('.') && !id.startsWith('@/') && !isBuiltin(id) && !declared.has(name) && !declared.has(types)) {
        console.error(`${file} imports undeclared package ${name}`)
        process.exitCode = 1
      }
    }
    node.forEachChild(visit)
  }
  visit(lease.sourceFile)
}
