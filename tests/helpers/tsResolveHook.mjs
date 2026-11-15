import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.(mjs|cjs|js|ts|tsx|json)$/.test(specifier) &&
      context.parentURL?.startsWith('file://')
    ) {
      for (const ext of ['.ts', '.tsx', '/index.ts']) {
        const candidateUrl = new URL(specifier + ext, context.parentURL)
        if (existsSync(fileURLToPath(candidateUrl))) {
          return nextResolve(candidateUrl.href, context)
        }
      }
    }
    return nextResolve(specifier, context)
  },
})
