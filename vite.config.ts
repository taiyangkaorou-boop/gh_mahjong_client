import { defineConfig } from "vitest/config";

const target = process.env.GBMJ_SERVER_URL ?? "http://127.0.0.1:8080";
const proxy = { "/v1": { target }, "/ws": { target, ws: true } };

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  test: { include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"] },
});
