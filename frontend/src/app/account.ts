import { detectServer } from '../standalone/detectServer'
import type { Session } from '../standalone/session'
import { callNative } from './native'

/** a session with the token of an account of the OpenCloud app, which renews it */
export async function sessionOfAccount(
  { name, type }: { name: string; type: string },
  { serverUrl, username }: { serverUrl: string; username: string }
): Promise<Session> {
  const server = await detectServer(serverUrl)
  if (server.kind !== 'found') {
    throw new Error(`No OpenCloud found at ${serverUrl}`)
  }
  const getToken = async () =>
    (await callNative<{ token: string }>('get_auth_token', { account: name, accountType: type }))
      .token
  let token = await getToken()
  return {
    serverUrl,
    protocol: server.protocol,
    apiUrl: server.apiUrl,
    username,
    password: '',
    token,
    account: { name, type },
    async renewToken() {
      await callNative('invalidate_auth_token', { account: name, accountType: type, token })
      token = await getToken()
      return token
    }
  }
}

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
  return sessionOfAccount({ name: account, type: accountType }, { serverUrl, username })
}
