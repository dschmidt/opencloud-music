/** the audio elements the page can listen to, and the context they play through once it does */
const elements: HTMLMediaElement[] = []
let graph: { context: AudioContext; output: GainNode } | undefined

function wire(element: HTMLMediaElement) {
  graph?.context.createMediaElementSource(element).connect(graph.output)
}

export function addToGraph(element: HTMLMediaElement) {
  elements.push(element)
  wire(element)
}

/** What plays, `output` is the node to listen to. There is no way back: the elements stay wired up. */
export async function getGraph() {
  if (!graph) {
    const context = new AudioContext()
    graph = { context, output: context.createGain() }
    graph.output.connect(context.destination)
    elements.forEach(wire)
  }
  await graph.context.resume()
  return graph
}
