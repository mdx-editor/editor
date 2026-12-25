import { describe, expect, it } from 'vite-plus/test'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const read = (path: string) => readFileSync(resolve(path), 'utf8')

describe('theme tokens', () => {
  it('imports every Radix scale together with its dark counterpart', () => {
    // Radix defines a scale's dark steps in a separate file, scoped to `.dark, .dark-theme`. Importing
    // one without the other leaves that scale light in both schemes, so the tokens deriving from it
    // cannot follow `dark-theme` — which is what left four of the five admonitions on light backgrounds.
    const imported = [...read('../styles/globals.css').matchAll(/@radix-ui\/colors\/([a-z]+(?:-dark)?)\.css/g)].map((match) => match[1])
    const missingDark = imported.filter((scale) => !scale.endsWith('-dark') && !imported.includes(`${scale}-dark`))

    expect(missingDark).toEqual([])
  })

  it('imports the Radix scales in globals.css only', () => {
    // A CSS module renames `.dark` and `.dark-theme`, also in the files it imports, but not `:root`. A scale imported
    // there sets its light steps on `:root` once more, after the dark ones of `globals.css` and of the host page, and
    // turns `<html class="dark">` light.
    const modules = readdirSync(resolve('../styles')).filter((file) => file.endsWith('.module.css'))
    const withScales = modules.filter((file) => read(`../styles/${file}`).includes('@radix-ui/colors/'))

    expect(withScales).toEqual([])
  })
})
