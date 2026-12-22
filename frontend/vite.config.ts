import { defineConfig } from '@opencloud-eu/extension-sdk'

export default defineConfig({
  name: 'music',
  test: { setupFiles: ['tests/unit/setup.ts'] }
})
