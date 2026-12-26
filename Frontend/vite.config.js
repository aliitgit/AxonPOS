import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'desktop-csp',
    apply: 'build',
    transformIndexHtml() {
      return [{ tag: 'meta', injectTo: 'head-prepend', attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' blob:; connect-src http://127.0.0.1:* http://localhost:*; frame-src 'self' blob:; object-src blob:; worker-src 'self' blob:",
      } }]
    },
  }],
  build: { sourcemap: false, minify: true },
  server: {
    port: 3000,
    strictPort: true,
  },
  base: './',

})
