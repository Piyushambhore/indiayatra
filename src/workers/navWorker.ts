let nodes: [number, number][] = []
let adj: [number, number][][] = []

function nearest(px: number, pz: number): number {
  let best = 0
  let bd = Infinity
  for (let i = 0; i < nodes.length; i++) {
    const d = Math.hypot(nodes[i][0] - px, nodes[i][1] - pz)
    if (d < bd) {
      bd = d
      best = i
    }
  }
  return best
}

interface RouteInitMsg {
  type: 'init'
  nodes: [number, number][]
  adj: [number, number][][]
}

interface RouteQueryMsg {
  type: 'route'
  id: number
  x1: number
  z1: number
  x2: number
  z2: number
}

self.onmessage = (e: MessageEvent<RouteInitMsg | RouteQueryMsg>) => {
  const msg = e.data
  if (msg.type === 'init') {
    nodes = msg.nodes
    adj = msg.adj
    return
  }
  if (!nodes.length) {
    self.postMessage({
      id: msg.id,
      pts: [
        [msg.x1, msg.z1],
        [msg.x2, msg.z2],
      ],
    })
    return
  }
  const s = nearest(msg.x1, msg.z1)
  const t = nearest(msg.x2, msg.z2)
  const n = nodes.length
  const dist = new Float64Array(n).fill(Infinity)
  const prev = new Int32Array(n).fill(-1)
  const vis = new Uint8Array(n)
  dist[s] = 0

  for (let iter = 0; iter < n; iter++) {
    let u = -1
    let best = Infinity
    for (let i = 0; i < n; i++) {
      if (!vis[i] && dist[i] < best) {
        best = dist[i]
        u = i
      }
    }
    if (u < 0 || u === t) break
    vis[u] = 1
    for (const [v, w] of adj[u]) {
      if (dist[u] + w < dist[v]) {
        dist[v] = dist[u] + w
        prev[v] = u
      }
    }
  }

  const out: [number, number][] = [[msg.x2, msg.z2]]
  for (let cur = t; cur >= 0; cur = prev[cur]) {
    out.push(nodes[cur])
    if (cur === s) break
  }
  out.push([msg.x1, msg.z1])
  self.postMessage({ id: msg.id, pts: out.reverse() })
}
