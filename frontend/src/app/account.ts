import { detectServer } from '../standalone/detectServer'
import type { Session } from '../standalone/session'
import { callNative } from './native'

/**
 * Signs in with an account of the OpenCloud Android app: the user picks it, Android asks once
 * whether the app may use it, and the OpenCloud app hands out its access token and renews it.
 */
export async function signInWithOpenCloudApp(): Promise<Session> {
  const { account, accountType, serverUrl, username } = await callNative<{
    account: string
    accountType: string
    serverUrl: string
    username: string
  }>('choose_account')
  const server = await detectServer(serverUrl)
  if (server.kind !== 'found') {
    throw new Error(`No OpenCloud found at ${serverUrl}`)
  }
  const getToken = async () =>
    (await callNative<{ token: string }>('get_auth_token', { account, accountType })).token
  let token = await getToken()
  return {
    serverUrl,
    protocol: server.protocol,
    apiUrl: server.apiUrl,
    username,
    password: '',
    token,
    async renewToken() {
      await callNative('invalidate_auth_token', { account, accountType, token })
      token = await getToken()
      return token
    }
  }
}
