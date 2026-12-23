import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { Modal } from '@opencloud-eu/web-pkg'
import StationForm from '../../src/components/browser/StationForm.vue'
import { bob } from './fixtures/library'

const OcTextInput = {
  props: ['modelValue', 'errorMessage', 'descriptionMessage'],
  emits: ['update:modelValue'],
  template: `<label>
    <input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />
    {{ errorMessage }}{{ descriptionMessage }}
  </label>`
}

const mountForm = (station = bob.station) => {
  const save = vi.fn(() => Promise.resolve())
  const wrapper = mount(StationForm, {
    props: { modal: {} as Modal, station, save },
    global: { components: { OcTextInput } }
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
      homePageUrl: undefined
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
})
