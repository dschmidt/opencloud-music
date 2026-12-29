import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import type { CastProvider, CastSession, CastSessionClose } from '../../src/cast/castPkg'
import { castDevice, connectCast } from '../../src/player/cast'

const handOver = vi.fn()
vi.mock('../../src/player/usePlayer', () => ({
  handOver: (...args: unknown[]) => handOver(...args)
}))
const engines = new Map<CastSession, object>()
vi.mock('../../src/player/castEngine', () => ({
  canPlay: (session: CastSession | null) => !!session?.show && !!session.playback,
  createCastEngine: ({ session }: { session: CastSession }) => {
    const engine = { onError: vi.fn(), release: vi.fn() }
    engines.set(session, engine)
    return engine
  }
}))

function provide() {
  const state = ref<'unavailable' | 'available' | 'connecting' | 'connected'>('available')
  const session = shallowRef<CastSession | null>(null)
  const open = (name: string) => {
    const closed = ref<CastSessionClose | null>(null)
    const opened = {
      target: { id: name, name, kinds: ['audio'] },
      closed,
      show: vi.fn(),
      playback: {},
      end: vi.fn()
    } as unknown as CastSession
    session.value = opened
    return {
      session: opened,
      close(reason: CastSessionClose) {
        closed.value = reason
        session.value = null
      }
    }
  }
  return {
    provider: { name: 'devices', state, targets: ref([]), session } as CastProvider,
    state,
    open
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve))

describe('playback that follows the cast sessions', () => {
  let speakers: ReturnType<typeof provide>
  let browser: ReturnType<typeof provide>

  beforeEach(() => {
    handOver.mockClear()
    speakers = provide()
    browser = provide()
    connectCast({
      providers: shallowRef([speakers.provider, browser.provider]),
      getMedia: vi.fn(),
      onError: vi.fn()
    })
  })

  it('hands playback to the device of a new session, and names it', async () => {
    const { session } = speakers.open('Home')
    await tick()

    expect(handOver).toHaveBeenLastCalledWith(engines.get(session), undefined)
    expect(castDevice.value).toBe('Home')
  })

  it('stays on the session that came last when the one before it ends', async () => {
    const home = speakers.open('Home')
    await tick()
    browser.open('Bathroom')
    await tick()
    handOver.mockClear()

    home.close('ended')
    await tick()

    expect(handOver).not.toHaveBeenCalled()
    expect(castDevice.value).toBe('Bathroom')
  })

  it('goes on in the page after a session that someone ended', async () => {
    const home = speakers.open('Home')
    await tick()

    home.close('ended')
    await tick()

    expect(handOver).toHaveBeenLastCalledWith(undefined, undefined)
    expect(castDevice.value).toBeUndefined()
  })

  it('waits in the page after a session that got lost', async () => {
    const home = speakers.open('Home')
    await tick()

    home.close('lost')
    await tick()

    expect(handOver).toHaveBeenLastCalledWith(undefined, false)
  })
})
