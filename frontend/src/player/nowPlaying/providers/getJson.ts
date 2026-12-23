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
