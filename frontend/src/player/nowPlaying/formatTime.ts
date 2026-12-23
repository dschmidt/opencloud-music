/** the time of day, `at` is in ms since the epoch */
export const formatTime = (at: number, language: string) =>
  new Date(at).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })

/** e.g. `5 min. ago`, both in ms since the epoch */
export function formatAgo(at: number, now: number, language: string) {
  const minutes = Math.max(Math.round((now - at) / 60_000), 1)
  const format = new Intl.RelativeTimeFormat(language, { style: 'short' })
  return minutes < 60
    ? format.format(-minutes, 'minute')
    : format.format(-Math.round(minutes / 60), 'hour')
}
