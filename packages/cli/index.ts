#!/usr/bin/env bun
import { client } from '../common/client'
import { runCli } from './program'

if (import.meta.main) {
  process.exitCode = await runCli(
    {
      client,
      init: async (...args) => (await import('../runtime/index')).init(...args),
      runtime: async (root) => {
        const page = process.env.OWNHOST_DEV_WEB === '1'
          ? '<a href="http://127.0.0.1:5173/">Open the development dashboard</a>'
          : undefined
        return (await import('../runtime/index')).run(root, page)
      },
      proxy: async (config) => (await import('../proxy/index')).runProxy(config),
    },
    process.argv.slice(2),
  )
}
