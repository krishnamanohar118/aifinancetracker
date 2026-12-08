import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const envDir = fileURLToPath(new URL("../", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, ["VITE_API_URL", "PORT"]);
  const localOrigin = `http://localhost:${Number(env.PORT) || 5000}`;
  const apiOrigin = new URL(env.VITE_API_URL || "/api", localOrigin).origin;

  return {
    plugins: [react()],
    envDir,
    server: {
      proxy: {
        "/api": { target: apiOrigin, changeOrigin: true },
      },
    },
  };
});
