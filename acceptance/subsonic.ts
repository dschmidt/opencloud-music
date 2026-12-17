import type { APIRequestContext } from '@playwright/test'

export const credentials = () => ({ u: 'admin', p: process.env.APP_TOKEN!, v: '1.16.1', c: 'acceptance' })

export async function subsonic(api: APIRequestContext, endpoint: string, params: Record<string, string> = {}) {
  const response = await api.get(`/rest/${endpoint}`, { params: { ...credentials(), f: 'json', ...params } })
  return (await response.json())['subsonic-response']
}
