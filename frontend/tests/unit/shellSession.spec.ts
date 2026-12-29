import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { session } from '../../src/standalone/session'
import { shareSessionWithShell } from '../../src/standalone/shellSession'

describe('the session the shell knows', () => {
  const fetchMock = vi.fn(() => Promise.resolve(new Response()))
  let stop: () => void

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockClear()
    session.value = undefined
  })

  afterEach(() => {
    stop()
    session.value = undefined
    vi.unstubAllGlobals()
  })

  it('tells the shell who signed in, right away, and when they sign out', () => {
    stop = shareSessionWithShell()
    fetchMock.mockClear()

    session.value = {
      serverUrl: 'https://cloud.test',
      protocol: 'opencloud',
      apiUrl: 'http://127.0.0.1:1/opencloud/abc',
      username: 'alan',
      password: 'app-token'
    }
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/standalone\/session$/), {
      method: 'PUT',
      body: JSON.stringify({
        serverUrl: 'https://cloud.test',
        username: 'alan',
        password: 'app-token'
      })
    })

    session.value = undefined
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/session$/), {
      method: 'DELETE'
    })
  })
})
