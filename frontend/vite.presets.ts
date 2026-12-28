import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

type Equations = Record<string, unknown>
interface Preset extends Equations {
  shapes: Equations[]
  waves: Equations[]
}

const id = 'virtual:visualization-presets'
/** Butterchurn takes an empty text for these, all others have to be functions */
const optional = ['pixel_eqs', 'point_eqs']
const names = ['init_eqs', 'frame_eqs', ...optional]

function compile(equations: Equations, more: Record<string, string> = {}) {
  const fields = Object.entries(equations)
    .filter(([key]) => !key.endsWith('_eqs_str') && !(key in more))
    .map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`)
  const functions = names
    .filter((name) => `${name}_str` in equations)
    .map((name) => {
      const source = (equations[`${name}_str`] as string) || ''
      return `${name}:${source || !optional.includes(name) ? `function(a){${source} return a;}` : `''`}`
    })
  const nested = Object.entries(more).map(([key, code]) => `${key}:${code}`)
  return `{${[...fields, ...functions, ...nested].join(',')}}`
}

const compileAll = (all: Equations[]) => `[${all.map((equations) => compile(equations)).join(',')}]`

/**
 * Brings the presets of the visualization with their equations as functions. Butterchurn turns
 * the text of an equation into one at runtime, which the Content-Security-Policy of OpenCloud Web
 * does not allow.
 */
export const visualizationPresets = (): Plugin => ({
  name: 'visualization-presets',
  resolveId: (source) => (source === id ? `\0${id}` : undefined),
  load(source) {
    if (source !== `\0${id}`) {
      return
    }
    const pack = createRequire(import.meta.url)(
      'butterchurn-presets/lib/butterchurnPresetsMinimal.min.js'
    )
    const presets: Record<string, Preset> = (pack.default ?? pack).getPresets()
    const compiled = Object.values(presets).map((preset) =>
      compile(preset, { shapes: compileAll(preset.shapes), waves: compileAll(preset.waves) })
    )
    return `export default [${compiled.join(',\n')}]`
  }
})
