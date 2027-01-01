import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{js,jsx}"],
    setupFiles: ["tests/unit/setup.js"],
    restoreMocks: true,
    // The tests decide themselves which API is used; a local .env must not change them
    env: { VITE_USE_MOCK: "", VITE_API_URL: "http://api.test/api/v1" },
  },
});
