import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3093";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 12_000 },
  use: {
    baseURL,
    browserName: "chromium",
    viewport: { width: 1440, height: 960 },
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm start -- --port 3093",
    url: baseURL,
    reuseExistingServer: false,
    env: {
      AEROPATH_AI_ENABLED: "0",
      LLM_API_KEY: "",
      LLM_MODEL: "",
      LLM_PROVIDER: "",
      LLM_BASE_URL: "",
    },
  },
});
