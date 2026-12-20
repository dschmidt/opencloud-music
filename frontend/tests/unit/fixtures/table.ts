import { defineComponent, getCurrentInstance, onMounted, ref } from 'vue'

interface Field {
  name: string
  sortDir?: string
}

/** what the playlist uses of the table of OpenCloud Web */
export const OcTable = defineComponent({
  name: 'OcTable',
  props: {
    data: { type: Array, required: true },
    fields: { type: Array, required: true },
    itemDomSelector: { type: Function, required: true },
    isHighlighted: { type: Function, required: true },
    sortBy: { type: String, default: undefined },
    sortDir: { type: String, default: undefined },
    dragDrop: Boolean,
    hover: Boolean,
    sticky: Boolean
  },
  emits: ['sort', 'highlight', 'contextmenuClicked', 'itemDragged'],
  methods: {
    getAriaSort(field: Field) {
      if (this.sortBy !== field.name) {
        return 'none'
      }
      return this.sortDir === 'asc' ? 'ascending' : 'descending'
    },
    sort(field: Field) {
      const isSorted = this.sortBy === field.name && this.sortDir
      const toggled = this.sortDir === 'desc' ? 'asc' : 'desc'
      this.$emit('sort', {
        sortBy: field.name,
        sortDir: isSorted ? toggled : field.sortDir || 'desc'
      })
    }
  },
  template: `
    <table>
      <thead>
        <tr>
          <th
            v-for="field in fields"
            :key="field.name"
            :aria-sort="field.sortable ? getAriaSort(field) : undefined"
          >
            <button v-if="field.sortable" @click="sort(field)">{{ field.title }}</button>
            <slot v-else-if="field.headerType === 'slot'" :name="field.name + 'Header'" />
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="item in data"
          :key="item.id"
          :class="['oc-tbody-tr-' + itemDomSelector(item), { 'oc-table-highlighted': isHighlighted(item) }]"
          :draggable="dragDrop"
          @click="$emit('highlight', [item, $event])"
          @contextmenu="$emit('contextmenuClicked', null, $event, item)"
          @dragstart="$emit('itemDragged', [item, $event])"
        >
          <td v-for="field in fields" :key="field.name">
            <slot :name="field.name" :item="item" />
          </td>
        </tr>
      </tbody>
      <tfoot v-if="$slots.footer">
        <tr>
          <td><slot name="footer" /></td>
        </tr>
      </tfoot>
    </table>`
})

/** the button of a row that opens its menu, and the menu once it got shown */
export const ContextMenuQuickAction = defineComponent({
  name: 'ContextMenuQuickAction',
  inheritAttrs: false,
  props: {
    item: { type: Object, required: true },
    title: { type: String, default: '' },
    resourceDomSelector: { type: Function, default: undefined }
  },
  emits: ['quickActionClicked'],
  setup(_, { expose }) {
    const isOpen = ref(false)
    expose({ drop: { show: () => (isOpen.value = true) } })
    return { isOpen }
  },
  template: `
    <button data-testid="menu-button" @click="$emit('quickActionClicked', $event)" />
    <div v-if="isOpen" class="oc-drop" :data-title="title">
      <slot name="contextMenu" :item="item" />
    </div>`
})

/**
 * a dropdown that shows its content once it got shown, and tells whether it got a place for that.
 * Without the mode `manual` a click on its toggle opens and closes it.
 */
export const OcDrop = defineComponent({
  name: 'OcDrop',
  props: {
    dropId: { type: String, default: undefined },
    title: { type: String, default: '' },
    toggle: { type: String, default: '' },
    mode: { type: String, default: undefined },
    paddingSize: { type: String, default: undefined },
    position: { type: String, default: undefined },
    popupType: { type: String, default: undefined },
    isMenu: { type: Boolean, default: true },
    enforceDropOnMobile: Boolean,
    closeOnClick: Boolean
  },
  emits: ['showDrop', 'hideDrop'],
  setup(props, { expose, emit }) {
    const anchor = ref<unknown>()
    const isOpen = ref(false)
    const instance = getCurrentInstance()
    onMounted(() => {
      if (props.mode === 'manual' || !props.toggle) {
        return
      }
      const root: ParentNode = instance?.proxy?.$el.getRootNode()
      root.querySelector(props.toggle)?.addEventListener('click', () => {
        isOpen.value = !isOpen.value
        emit(isOpen.value ? 'showDrop' : 'hideDrop')
      })
    })
    expose({
      show: (options?: { anchorElement?: unknown }) => {
        anchor.value = options?.anchorElement
        isOpen.value = true
        emit('showDrop')
      }
    })
    return { anchor, isOpen }
  },
  template: `
    <div v-if="isOpen" :id="dropId" class="oc-drop" :data-title="title" :data-at-pointer="!!anchor">
      <slot />
    </div>`
})

export const ContextActionMenu = defineComponent({
  name: 'ContextActionMenu',
  props: {
    menuSections: { type: Array, required: true },
    actionOptions: { type: Object, required: true }
  },
  template: `
    <ul>
      <template v-for="section in menuSections" :key="section.name">
        <li v-for="action in section.items" :key="action.name">
          <button :data-action="action.name" @click="action.handler(actionOptions)">
            {{ action.label(actionOptions) }}
          </button>
        </li>
      </template>
    </ul>`
})
