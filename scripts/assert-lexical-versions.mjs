import { execFileSync } from 'node:child_process'
import { parseAllDocuments } from 'yaml'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const expectedVersion = '0.48.0'
const expectedRange = '^0.48.0'
const expectedDirectPackages = [
  '@lexical/clipboard',
  '@lexical/extension',
  '@lexical/history',
  '@lexical/link',
  '@lexical/list',
  '@lexical/markdown',
  '@lexical/plain-text',
  '@lexical/react',
  '@lexical/rich-text',
  '@lexical/selection',
  '@lexical/utils',
  'lexical'
]

const packageJson = JSON.parse(await readFile('package.json', 'utf8'))
const directLexicalPackages = Object.entries(packageJson.dependencies ?? {})
  .filter(([name]) => name === 'lexical' || name.startsWith('@lexical/'))
  .sort(([left], [right]) => left.localeCompare(right))

const failures = []

if (JSON.stringify(directLexicalPackages.map(([name]) => name)) !== JSON.stringify(expectedDirectPackages)) {
  failures.push(`direct Lexical declarations differ: ${directLexicalPackages.map(([name]) => name).join(', ')}`)
}

for (const [name, range] of directLexicalPackages) {
  if (range !== expectedRange) {
    failures.push(`${name} declares ${range}; expected ${expectedRange}`)
  }
}

const isLexical = (name) => name === 'lexical' || name.startsWith('@lexical/')
const locked = new Map()
// pnpm stores the package manager and project graphs in separate YAML documents.
for (const doc of parseAllDocuments(await readFile('pnpm-lock.yaml', 'utf8'))) {
  if (doc.errors.length) throw doc.errors[0]
  const lock = doc.toJS()
  for (const key of Object.keys(lock.snapshots ?? {})) {
    const match = /^(lexical|@lexical\/[^@]+)@([^()]+)/.exec(key)
    if (!match) continue
    const [, name, version] = match
    if (version !== expectedVersion || !lock.packages?.[name + '@' + version]) {
      failures.push(`Invalid locked Lexical package: ${key}`)
    }
    locked.set(name, (locked.get(name) ?? 0) + 1)
  }
}

const [root] = JSON.parse(
  execFileSync('pnpm', ['list', '--json', '--depth', 'Infinity'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024
  })
)
const installed = new Map()
function collect(dependencies) {
  for (const [name, entry] of Object.entries(dependencies ?? {})) {
    if (isLexical(name)) {
      if (!installed.has(name)) installed.set(name, new Set())
      installed.get(name).add(entry.path)
    }
    collect(entry.dependencies)
    collect(entry.optionalDependencies)
  }
}
collect(root.dependencies)
collect(root.devDependencies)
for (const name of new Set([...expectedDirectPackages, ...locked.keys(), ...installed.keys()])) {
  const paths = installed.get(name) ?? new Set()
  if (!paths.size || paths.size !== locked.get(name)) failures.push(`${name}: locked ${locked.get(name) ?? 0}, installed ${paths.size}`)
  for (const dir of paths) {
    const manifest = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))
    if (manifest.name !== name || manifest.version !== expectedVersion)
      failures.push(`${dir} installs ${manifest.name}@${manifest.version}`)
  }
}

if (failures.length) throw new Error(failures.join('\n'))
console.log(`Verified ${installed.size} Lexical packages at ${expectedVersion}.`)
