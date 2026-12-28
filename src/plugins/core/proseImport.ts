// Compare by identity so custom nodes, visitors and parser extensions always
// get an exact count, even when they handle the same syntax as built-in ones.
const builtins = new WeakSet<object>()

export function registerProseImports(...items: object[]) {
  for (const item of items) builtins.add(item)
}

export function isProseImport(item: object) {
  return builtins.has(item)
}
