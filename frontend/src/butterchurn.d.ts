declare module 'butterchurn' {
  export interface Visualizer {
    connectAudio(node: AudioNode): void
    disconnectAudio(node: AudioNode): void
    loadPreset(preset: object, blendSeconds: number): void
    setRendererSize(width: number, height: number): void
    render(): void
  }
  const butterchurn: {
    createVisualizer(
      context: AudioContext,
      canvas: HTMLCanvasElement,
      options: { width: number; height: number }
    ): Visualizer
  }
  export default butterchurn
}

declare module 'virtual:visualization-presets' {
  const presets: object[]
  export default presets
}
