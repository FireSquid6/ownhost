#!/usr/bin/env bun
import { client } from '../common/client'
import { runCli } from './program'

if (import.meta.main) {
  process.exitCode = await runCli(
    {
      client,
      init: async (...args) => (await import('../runtime/index')).init(...args),
      runtime: async (root) => (await import('../runtime/index')).run(root),
      proxy: async (config) => (await import('../proxy/index')).runProxy(config),
    },
    process.argv.slice(2),
  )
}
