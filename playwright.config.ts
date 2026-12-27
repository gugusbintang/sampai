import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:3100";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 150_000,
  expect: { timeout: 60_000 },
  fullyParallel: true,
  workers: 3,
  use: { ...devices["Pixel 7"], baseURL: url, screenshot: "only-on-failure" },
  webServer: {
    command: "npx next build && npx next start -p 3100",
    url: `${url}/api/health`,
    timeout: 120_000,
    env: { NEXT_PUBLIC_RECLAIM_SECONDS: "20", CLAIMS_PER_HOUR: "100" },
  },
});
