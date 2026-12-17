export default {
  changeTypes: [
    {
      title: '💥 Breaking changes',
      labels: ['Type:Breaking-Change'],
      bump: 'major',
      weight: 3
    },
    {
      title: '🔒 Security',
      labels: ['Type:Security'],
      bump: 'patch',
      weight: 2
    },
    {
      title: '✨ Features',
      labels: ['Type:Feature'],
      bump: 'minor',
      weight: 1
    },
    {
      title: '📈 Enhancement',
      labels: ['Type:Enhancement'],
      bump: 'minor'
    },
    {
      title: '🐛 Bug Fixes',
      labels: ['Type:Bug'],
      bump: 'patch'
    },
    {
      title: '📚 Documentation',
      labels: ['Type:Documentation'],
      bump: 'patch'
    },
    {
      title: '✅ Tests',
      labels: ['Type:Test'],
      bump: 'patch'
    },
    {
      title: '📦️ Dependencies',
      labels: ['Type:Dependencies'],
      bump: 'patch',
      weight: -1
    }
  ],
  useVersionPrefixV: true,
  // Remove this after the release of 1.0.0, the labels decide the version from then on.
  getNextVersion: () => '1.0.0',
  useLatestRelease: ({ nextVersion }) => !nextVersion.includes('-')
}
