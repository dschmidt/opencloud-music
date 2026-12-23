/** the text without spaces around it, `undefined` for an empty one or anything else */
export const toText = (value: unknown) =>
  typeof value === 'string' ? value.trim() || undefined : undefined

/** `undefined` for an answer without content */
export async function getJson(
  request: typeof fetch,
  url: string,
  { signal }: { signal: AbortSignal }
) {
  const response = await request(url, { signal })
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`)
  }
  return response.status === 204 ? undefined : await response.json()
}
