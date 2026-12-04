import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { isMigrationFile } from "./scripts/migration-plan.mjs";

function hasGlobbedMigrations(root: string): boolean {
  try {
    return readdirSync(join(root, "migrations")).some(isMigrationFile);
  } catch {
    return false;
  }
}

function pgliteBootstrapPlugin(): Plugin {
  return {
    name: "botmessenger:pglite-bootstrap",
    apply: "serve",
    async configureServer(server) {
      if (!hasGlobbedMigrations(server.config.root)) return;
      const mod = (await server.ssrLoadModule("/src/lib/db.ts")) as {
        ensureDbReady?: () => Promise<void>;
      };
      if (typeof mod.ensureDbReady === "function") {
        await mod.ensureDbReady();
      }
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  server: {
    host: true,
    port: 3000,
    strictPort: false,
  },
  preview: {
    host: "127.0.0.1",
    port: 3000,
    strictPort: false,
  },
  resolve: {
    tsconfigPaths: true,
  },
  ssr: {
    external: ["@electric-sql/pglite"],
  },
  plugins: [
    pgliteBootstrapPlugin(),
    tailwindcss(),
    tanstackStart({
      server: { build: { inlineCss: true } },
    }),
    ...(command === "build" || isPreview
      ? [
          nitro({
            ...(process.env.VERCEL ? { preset: "vercel" } : {}),
            traceDeps: ["@electric-sql/pglite"],
          }),
        ]
      : []),
    viteReact(),
  ],
}));
