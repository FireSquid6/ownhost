import { cpus, freemem, hostname, totalmem, uptime } from 'node:os'
import { statfsSync } from 'node:fs'
import { processes } from 'systeminformation'
import type { Snapshot } from '../common'

function ticks() {
  let idle = 0,
    total = 0
  for (const { times } of cpus()) {
    idle += times.idle
    total += times.idle + times.user + times.sys + times.nice + times.irq
  }
  return { idle, total }
}
export function telemetry(root: string) {
  let last = ticks()
  let cpu = 0
  const usage = new Map<string, { cpu: number; memoryMB: number }>()
  function host(proxy: Snapshot['host']['proxy']) {
    const disk = statfsSync(root)
    return {
      name: hostname(),
      proxy,
      uptime: uptime(),
      cpu,
      memoryMB: Math.round((totalmem() - freemem()) / 2 ** 20),
      totalMemoryMB: Math.round(totalmem() / 2 ** 20),
      diskGB: Math.round(((disk.blocks - disk.bfree) * disk.bsize) / 2 ** 30),
      totalDiskGB: Math.round((disk.blocks * disk.bsize) / 2 ** 30),
    }
  }
  let sampling = false
  async function sample(pids: Map<string, number>) {
    if (sampling) return
    const now = ticks()
    if (now.total > last.total)
      cpu = Math.round(100 * (1 - (now.idle - last.idle) / (now.total - last.total)))
    last = now
    sampling = true
    try {
      const list = pids.size ? (await processes()).list : []
      usage.clear()
      for (const [id, pid] of pids) {
        if (!list.some((item) => item.pid === pid)) continue
        const tree = new Set([pid])
        let count = 0
        while (tree.size !== count) {
          count = tree.size
          for (const item of list) if (tree.has(item.parentPid)) tree.add(item.pid)
        }
        const members = list.filter((item) => tree.has(item.pid))
        usage.set(id, {
          cpu: Math.round(members.reduce((sum, item) => sum + item.cpu, 0)),
          memoryMB: Math.round(members.reduce((sum, item) => sum + item.memRss, 0) / 1024),
        })
      }
    } finally {
      sampling = false
    }
  }
  return { host, sample, usage }
}
