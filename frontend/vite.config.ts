import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "three",
              test: /node_modules[\\/]three/,
              priority: 20,
            },
            {
              name: "mediapipe",
              test: /node_modules[\\/]@mediapipe[\\/]tasks-vision/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
