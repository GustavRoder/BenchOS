import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const proxyRules = {
  "/uploads": {
    target: "http://127.0.0.1:4000",
    changeOrigin: true,
  },
  "/api": {
    target: "http://127.0.0.1:4000",
    changeOrigin: true,
  },
};

const allowedHosts = ["localhost", "127.0.0.1", "benchos.example.org"];

export default defineConfig({
  define: {
    "import.meta.env.VITE_BENCHOS_VERSION": JSON.stringify(process.env.npm_package_version ?? "0.1.0")
  },
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/molstar/")) {
            return "molstar";
          }
        }
      }
    }
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts,
    proxy: proxyRules,
    fs: {
      allow: [".."]
    }
  },
  preview: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts,
    proxy: proxyRules,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    api: false,
    deps: {
      optimizer: {
        enabled: false
      }
    }
  }
});
