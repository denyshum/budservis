import { resolve } from "node:path";
import { defineConfig, loadEnv, type Connect } from "vite";
import react from "@vitejs/plugin-react";

const redirectCabinet: Connect.NextHandleFunction = (req, res, next) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== "/dispatcher.html" && url.pathname !== "/cabinet") return next();
  res.writeHead(308, { Location: "/cabinet/" + url.search });
  res.end();
};

export default defineConfig(({ mode }) => ({
  root: "apps/web",
  envDir: resolve("."),
  plugins: [
    react(),
    {
      name: "cabinet-redirect",
      configureServer(server) {
        server.middlewares.use(redirectCabinet);
      },
      configurePreviewServer(server) {
        server.middlewares.use(redirectCabinet);
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: { "/api": `http://127.0.0.1:${loadEnv(mode, resolve("."), "PORT").PORT || 3000}` },
  },
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve("apps/web/index.html"),
        cabinet: resolve("apps/web/cabinet/index.html"),
      },
    },
  },
}));
