import { vi } from 'vitest'

/** what a drag carries, the one of the test environment refuses to take a picture */
export function createDataTransfer() {
  const dataTransfer = new DataTransfer()
  vi.spyOn(dataTransfer, 'setDragImage').mockImplementation(() => {})
  return dataTransfer
}
