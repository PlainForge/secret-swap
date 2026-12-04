import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Keep Firebase in its own long-cached chunk so app updates don't re-download it.
        manualChunks(id) {
          // Messaging (push) stays out so it is only downloaded when someone turns alerts on.
          if (/node_modules[\/]@?firebase[\/](messaging|installations)/.test(id)) return 'firebase-push';
          if (/node_modules[\/](@firebase|firebase)[\/]/.test(id)) return 'firebase';
        },
      },
    },
  },
});
