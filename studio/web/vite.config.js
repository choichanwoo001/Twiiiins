import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5175,
    host: '127.0.0.1',
    proxy: {
      '/api/studio': {
        target: 'http://127.0.0.1:4170',
        changeOrigin: false
      }
    }
  }
});
