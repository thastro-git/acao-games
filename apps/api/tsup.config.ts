import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  outDir: "dist",
  clean: true,
  // Inclui o pacote compartilhado no bundle (ele é TypeScript puro).
  noExternal: ["@acao/core"],
});
