import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, unref } from 'vue'
import SignIn from '../../src/standalone/SignIn.vue'
import { setStandaloneConfig } from '../../src/standalone/config'
import { session } from '../../src/standalone/session'
import { answersBeforeSignIn, stubFetch } from './fixtures/servers'

const OcTextInput = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: String, default: '' }, label: { type: String, default: '' } },
  emits: ['update:modelValue'],
  setup:
    (props, { emit, attrs }) =>
    () =>
      h('label', [
        h('span', props.label),
        h('input', {
          'data-testid': attrs['data-testid'],
          value: props.modelValue,
          onInput: (event: Event) =>
            emit('update:modelValue', (event.target as HTMLInputElement).value)
        })
      ])
})
const OcButton = defineComponent({
  inheritAttrs: false,
  props: { submit: { type: String, default: 'button' }, disabled: Boolean },
  setup:
    (props, { slots, attrs }) =>
    () =>
      h(
        'button',
        { type: props.submit, disabled: props.disabled, 'data-testid': attrs['data-testid'] },
        slots.default?.()
      )
})

const passwords: Record<string, string> = { lemmy: 'enc:61636521' }

function signInAnswer(url: URL) {
  const ok = passwords[url.searchParams.get('u') ?? ''] === url.searchParams.get('p')
  return new Response(
    JSON.stringify({
      'subsonic-response': ok
        ? { status: 'ok' }
        : { status: 'failed', error: { code: 40, message: 'Wrong username or password' } }
    })
  )
}

async function mountSignIn(serverUrl?: string) {
  setStandaloneConfig({ serverUrl })
  const wrapper = mount(SignIn, {
    global: { stubs: { OcTextInput, OcButton, OcIcon: { template: '<i />' } } }
  })
  await vi.runAllTimersAsync()
  await flushPromises()
  return wrapper
}

const detected = (wrapper: Awaited<ReturnType<typeof mountSignIn>>) =>
  wrapper.find('[data-testid="music-sign-in-detected"]').text()

async function fill(
  wrapper: Awaited<ReturnType<typeof mountSignIn>>,
  username: string,
  password: string
) {
  await wrapper.find('[data-testid="music-sign-in-username"]').setValue(username)
  await wrapper.find('[data-testid="music-sign-in-password"]').setValue(password)
  await wrapper.find('form').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  vi.useFakeTimers()
  stubFetch({
    ...answersBeforeSignIn,
    'https://navidrome.test/rest/ping?f=json&u=': signInAnswer,
    'https://navidrome.test/rest/ping?u=': signInAnswer
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  session.value = undefined
  setStandaloneConfig(undefined)
})

describe('SignIn', () => {
  it('fills in the server of the configuration and names what answers there', async () => {
    const wrapper = await mountSignIn('https://navidrome.test')
    expect(
      wrapper.find<HTMLInputElement>('[data-testid="music-sign-in-server"]').element.value
    ).toBe('https://navidrome.test')
    expect(detected(wrapper)).toBe('navidrome 0.65.0 Subsonic')
    expect(wrapper.find('[data-testid="music-sign-in-found"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="music-sign-in-protocol"]').text()).toBe('Subsonic')
    expect(wrapper.text()).toContain('Password')
  })

  it('asks for an app token on OpenCloud, with OpenCloud Music in front of it or without', async () => {
    const wrapper = await mountSignIn('https://cloud.test')
    expect(detected(wrapper)).toBe('OpenCloud 9.4.0 OpenCloud')
    expect(wrapper.text()).toContain('App token')

    const withMusic = await mountSignIn('https://music-cloud.test')
    expect(detected(withMusic)).toBe('OpenCloud Music 1.2.0 Subsonic')
    expect(withMusic.text()).toContain('App token')
  })

  it('keeps the sign-in closed where no music server answers', async () => {
    const wrapper = await mountSignIn('https://website.test')
    expect(detected(wrapper)).toBe('No music server found at this address.')
    expect(wrapper.find('[data-testid="music-sign-in-found"]').exists()).toBe(false)
    expect(
      wrapper.find('[data-testid="music-sign-in-submit"]').attributes('disabled')
    ).toBeDefined()

    await wrapper.find('[data-testid="music-sign-in-server"]').setValue('https://navidrome.test')
    expect(detected(wrapper)).toBe('Looking for a music server…')
    await vi.runAllTimersAsync()
    await flushPromises()
    expect(detected(wrapper)).toBe('navidrome 0.65.0 Subsonic')
  })

  it('shows what the server says to wrong credentials, and signs in with the right ones', async () => {
    const wrapper = await mountSignIn('https://navidrome.test')
    await fill(wrapper, 'lemmy', 'wrong')
    expect(wrapper.find('[data-testid="music-sign-in-failure"]').text()).toBe(
      'Wrong username or password'
    )
    expect(unref(session)).toBeUndefined()

    await fill(wrapper, 'lemmy', 'ace!')
    expect(wrapper.find('[data-testid="music-sign-in-failure"]').exists()).toBe(false)
    expect(unref(session)).toEqual({
      serverUrl: 'https://navidrome.test',
      protocol: 'subsonic',
      apiUrl: 'https://navidrome.test/',
      username: 'lemmy',
      password: 'ace!'
    })
  })
})
