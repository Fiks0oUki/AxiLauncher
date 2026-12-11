import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const PROD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https:;"
const DEV_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https: ws://localhost:* ws://127.0.0.1:*;"

// Vite dev needs eval + inline (React Refresh preamble) + a WebSocket.
// Production keeps the strict CSP.
function cspPlugin(): Plugin {
  return {
    name: 'axi-csp',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const csp = ctx.server ? DEV_CSP : PROD_CSP
        return html.replace(
          /(<meta[^>]*http-equiv="Content-Security-Policy"[^>]*content=")[^"]*(")/,
          `$1${csp}$2`
        )
      }
    }
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react(), tailwindcss(), cspPlugin()]
  }
})
