import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import svgr from 'vite-plugin-svgr'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: { alias: { '@': resolve('src') } },
  plugins: [
    react({}),
    svgr({
      svgrOptions: {
        svgo: true,
        replaceAttrValues: { black: 'currentColor' }
      }
    })
  ],
  server: {
    proxy: {
      '/uploads': 'http://localhost:65432'
    }
  },
  css: {
    modules: {
      scopeBehaviour: 'local',
      localsConvention: 'camelCaseOnly'
    }
  }
})
