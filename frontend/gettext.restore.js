import { readFileSync, writeFileSync } from 'node:fs'
import PO from 'pofile'
import config from './gettext.config.js'

const translations = JSON.parse(readFileSync('l10n/translations.json', 'utf8'))

for (const locale of config.output.locales) {
  const path = `${config.output.path}/${locale}/app.po`
  const po = PO.parse(readFileSync(path, 'utf8'))
  for (const item of po.items) {
    const translation = translations[locale]?.[item.msgid]
    if (translation && !item.msgstr.some(Boolean)) {
      item.msgstr = [translation].flat()
    }
  }
  writeFileSync(path, po.toString())
}
