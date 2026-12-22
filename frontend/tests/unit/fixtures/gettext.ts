import { createGettext } from 'vue3-gettext'
import translations from '../../../l10n/translations.json'

/** English unless a test sets `current` to another language */
export const gettext = createGettext({
  availableLanguages: { en: 'English', de: 'Deutsch' },
  defaultLanguage: 'en',
  silent: true,
  translations
})
