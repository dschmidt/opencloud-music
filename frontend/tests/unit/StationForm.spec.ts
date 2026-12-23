import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { Modal } from '@opencloud-eu/web-pkg'
import type { Station } from '../../src/library/types'
import { createLibrary, type Library } from '../../src/library/library'
import { bob, createFakeService } from './fixtures/library'

let service = createFakeService()
let library: Library = createLibrary(service.http)
vi.mock('../../src/library/useLibrary', () => ({ useLibrary: () => library }))
const pickPicture = vi.fn<(onPick: (coverArt: string) => void) => void>()
vi.mock('../../src/library/usePicturePicker', () => ({
  pictureTypes: ['image/png'],
  usePicturePicker: () => pickPicture
}))
URL.createObjectURL = () => 'blob:cover'
URL.revokeObjectURL = () => {}

import StationForm from '../../src/components/browser/StationForm.vue'

const OcTextInput = {
  props: ['modelValue', 'errorMessage', 'descriptionMessage'],
  emits: ['update:modelValue'],
  template: `<label>
    <input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />
    {{ errorMessage }}{{ descriptionMessage }}
  </label>`
}

const mountForm = (props: { station?: Station } = { station: bob.station }) => {
  const save = vi.fn((_: Omit<Station, 'id'>, _picture?: File) => Promise.resolve())
  const wrapper = mount(StationForm, {
    props: { modal: {} as Modal, ...props, save },
    global: {
      components: { OcTextInput },
      stubs: { OcIcon: true, OcButton: { template: '<button><slot /></button>' } }
    }
  })
  const [name, stream, homepage] = wrapper.findAll('input')
  const isDisabled = () => wrapper.emitted('update:confirmDisabled')?.at(-1)?.[0]
  return { wrapper, save, name, stream, homepage, isDisabled }
}

describe('StationForm', () => {
  it('can be confirmed once it has a name and an address', async () => {
    const { wrapper, save, name, stream, isDisabled } = mountForm({})
    expect(isDisabled()).toBe(true)

    await name.setValue(' Wacken ')
    await stream.setValue('wacken.test')
    expect(isDisabled()).toBe(true)
    expect(wrapper.text()).toContain('An address starts with')

    await stream.setValue(' https://wacken.test/live ')
    expect(isDisabled()).toBe(false)
    await wrapper.vm.onConfirm()
    expect(save).toHaveBeenCalledWith(
      {
        name: 'Wacken',
        streamUrl: 'https://wacken.test/live',
        homePageUrl: undefined,
        coverArt: undefined
      },
      undefined
    )
  })

  it('starts with the station to edit and tells about an address without https', () => {
    const { wrapper, name, stream, homepage, isDisabled } = mountForm()
    expect([name, stream, homepage].map(({ element }) => element.value)).toEqual([
      'Radio BOB',
      'http://bob.test/live',
      'https://bob.test'
    ])
    expect(isDisabled()).toBe(false)
    expect(wrapper.text()).toContain('only play stations over https')
  })

  it('confirms with Enter', async () => {
    const { wrapper } = mountForm()
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('confirm')).toHaveLength(1)
  })

  it('picks a cover, keeps it and removes it', async () => {
    const { wrapper, save } = mountForm()
    await flushPromises()
    const getCover = () => {
      wrapper.vm.onConfirm()
      return save.mock.lastCall?.[0].coverArt
    }
    expect(getCover()).toBeUndefined()

    pickPicture.mockImplementationOnce((onPick) => onPick('s!1'))
    await wrapper.find('[data-testid="music-station-cover-pick"]').trigger('click')
    expect(getCover()).toBe('s!1')

    await wrapper.find('[data-testid="music-station-cover-remove"]').trigger('click')
    expect(getCover()).toBe('')
  })

  it('uploads a picture only when the station gets saved', async () => {
    const { wrapper, save } = mountForm()
    await flushPromises()
    const input = wrapper.find<HTMLInputElement>('[data-testid="music-station-cover-file"]')
    const pick = async (file: File) => {
      Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
      await input.trigger('change')
    }
    await pick(new File(['x'], 'notes.txt', { type: 'text/plain' }))
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    await wrapper.vm.onConfirm()
    expect(save.mock.lastCall?.[1]).toBeUndefined()

    const logo = new File(['x'], 'logo.png', { type: 'image/png' })
    await pick(logo)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.find('img').attributes('src')).toBe('blob:cover')
    await wrapper.vm.onConfirm()
    expect(save.mock.lastCall?.[1]).toBe(logo)

    await wrapper.find('[data-testid="music-station-cover-remove"]').trigger('click')
    expect(wrapper.find('img').exists()).toBe(false)
    await wrapper.vm.onConfirm()
    expect(save.mock.lastCall?.[1]).toBeUndefined()
  })

  it('offers no cover on a server that does not take one', async () => {
    service = createFakeService()
    service.failing.add('getOpenSubsonicExtensions')
    library = createLibrary(service.http)
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    const { wrapper } = mountForm()
    await flushPromises()
    expect(wrapper.find('[data-testid="music-station-cover"]').exists()).toBe(false)
  })
})
