import { config } from '@vue/test-utils'
import { afterEach } from 'vitest'
import { gettext } from './fixtures/gettext'

config.global.plugins.push(gettext)
afterEach(() => {
  gettext.current = 'en'
})
