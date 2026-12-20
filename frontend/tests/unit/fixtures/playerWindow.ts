import { vi } from 'vitest'

/** stands in for a window that stays on top: a document of its own, and closing it tells whoever listens */
export function createFakeWindow() {
  const listeners: (() => void)[] = []
  return {
    document: document.implementation.createHTMLDocument('player'),
    addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
    close: vi.fn(() => listeners.forEach((listener) => listener()))
  } as unknown as Window & { close: ReturnType<typeof vi.fn> }
}
