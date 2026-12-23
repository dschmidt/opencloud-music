import type { z } from 'zod'

/** `undefined` for an answer without content */
export async function getJson<T>(
  request: typeof fetch,
  { url, schema, signal }: { url: string; schema: z.ZodType<T>; signal: AbortSignal }
) {
  const response = await request(url, { signal })
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`)
  }
  return response.status === 204 ? undefined : schema.parse(await response.json())
}
