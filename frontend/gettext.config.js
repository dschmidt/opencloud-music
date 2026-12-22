export default {
  input: { path: './src', include: ['**/*.ts', '**/*.vue'] },
  output: {
    locales: ['de'],
    path: './l10n/locale',
    potPath: '../template.pot',
    jsonPath: '../translations.json',
    flat: false,
    linguas: false,
    locations: false
  }
}
