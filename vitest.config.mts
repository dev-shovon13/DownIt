import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, ".") },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts", "tests/components/**/*.test.tsx"],
    environment: "node",
    setupFiles: ["tests/setup.ts"],
    restoreMocks: true,
    // jsdom component tests are CPU-bound; leave headroom when the machine is busy (dev server, CI).
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      include: ["lib/**", "components/**", "app/api/**"],
      exclude: ["components/ui/**", "**/*.d.ts"],
      reporter: ["text-summary", "html", "json-summary"],
    },
  },
});
