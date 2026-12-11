import { defineConfig } from "@playwright/test";
import process from "node:process";
import { fileURLToPath } from "node:url";

const backend = "http://127.0.0.1:8209";
const frontend = "http://127.0.0.1:5182";

export default defineConfig({
  testDir: "./qa",
  outputDir: "../.local/qa-results",
  use: {
    baseURL: frontend,
    channel: process.env.QA_BROWSER || undefined,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "python scripts/qa_server.py",
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      url: `${backend}/api/health`,
    },
    {
      command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5182 --strictPort",
      url: frontend,
      env: { VITE_API_URL: `${backend}/api`, VITE_DEMO_MODE: "true" },
    },
  ],
});
