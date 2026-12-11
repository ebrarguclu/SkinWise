import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    // jsdom gives tests a fake browser (document, window) so React components can render.
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    css: false,
    // Tests always use the in-browser chat mock, whatever a developer has in frontend/.env
    env: { VITE_CHAT_MOCK: 'true' },
  },
})
