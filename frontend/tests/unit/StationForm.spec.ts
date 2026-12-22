import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { Modal } from '@opencloud-eu/web-pkg'
import type { Picture } from '../../src/library/usePicturePicker'
import type { EditedStation } from '../../src/library/types'
import { createLibrary, type Library } from '../../src/library/library'
import { bob, createFakeService } from './fixtures/library'

let service = createFakeService()
let library: Library = createLibrary(service.http)
vi.mock('../../src/library/useLibrary', () => ({ useLibrary: () => library }))
const pickPicture = vi.fn<(onPick: (picture: Picture) => void) => void>()
vi.mock('../../src/library/usePicturePicker', () => ({ usePicturePicker: () => pickPicture }))
URL.createObjectURL = () => 'blob:cover'

import StationForm from '../../src/components/browser/StationForm.vue'

const OcTextInput = {
  props: ['modelValue', 'errorMessage', 'descriptionMessage'],
  emits: ['update:modelValue'],
  template: `<label>
    <input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />
    {{ errorMessage }}{{ descriptionMessage }}
  </label>`
}

const mountForm = (station = bob.station) => {
  const save = vi.fn((_: EditedStation) => Promise.resolve())
  const wrapper = mount(StationForm, {
    props: { modal: {} as Modal, station, save },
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
    const { wrapper, save, name, stream, homepage, isDisabled } = mountForm(undefined)
    await wrapper.setProps({ station: undefined })
    await name.setValue('')
    await stream.setValue('')
    await homepage.setValue('')
    expect(isDisabled()).toBe(true)

    await name.setValue(' Wacken ')
    await stream.setValue('wacken.test')
    expect(isDisabled()).toBe(true)
    expect(wrapper.text()).toContain('An address starts with')

    await stream.setValue(' https://wacken.test/live ')
    expect(isDisabled()).toBe(false)
    await wrapper.vm.onConfirm()
    expect(save).toHaveBeenCalledWith({
      name: 'Wacken',
      streamUrl: 'https://wacken.test/live',
      homePageUrl: undefined,
      coverArtUrl: undefined
    })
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
      return save.mock.lastCall?.[0].coverArtUrl
    }
    expect(getCover()).toBeUndefined()

    pickPicture.mockImplementationOnce((onPick) =>
      onPick({ coverArt: 's!1', url: 'https://cloud.test/1' })
    )
    await wrapper.find('[data-testid="music-station-cover-pick"]').trigger('click')
    expect(getCover()).toBe('https://cloud.test/1')

    await wrapper.find('[data-testid="music-station-cover-remove"]').trigger('click')
    expect(getCover()).toBe('')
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
