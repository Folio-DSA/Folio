import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.ARXIV_API_PROXY || 'http://127.0.0.1:8000'
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(target).hostname)
  const proxy = {
    '/api': {
      target,
      // Keep the browser's Host and Origin aligned for Django on any local Vite port.
      changeOrigin: !local,
      rewrite: (path: string) => path.replace(/^\/api/, ''),
    },
  }
  return {
    plugins: [
      tailwindcss(),
      react(),
      babel({ presets: [reactCompilerPreset()] }),
    ],
    resolve: { dedupe: ['react', 'react-dom'] },
    server: { proxy },
    preview: { proxy },
  }
})
