import { defineConfig } from '@opencloud-eu/extension-sdk'
import { visualizationPresets } from './vite.presets'

export default defineConfig({
  name: 'music',
  plugins: [visualizationPresets()],
  test: { setupFiles: ['tests/unit/setup.ts'] }
})
