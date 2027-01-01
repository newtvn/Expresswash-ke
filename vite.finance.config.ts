import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// The finance portal: its own site, sharing the code in src/.
export default defineConfig({
  root: path.resolve(__dirname, "finance"),
  envDir: __dirname,
  css: { postcss: __dirname },
  server: { host: "::", port: 8081 },
  preview: { port: 8081 },
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  build: { outDir: path.resolve(__dirname, "dist-finance"), emptyOutDir: true, target: "es2020" },
});
