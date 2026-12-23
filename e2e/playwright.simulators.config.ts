import { defineConfig, devices } from "@playwright/test";

const nodeStallsOnTraceArchives =
  Number(process.versions.node.split(".")[0]) >= 26;

export default defineConfig({
  testDir: "./tests/simulators",
  globalSetup: "./global-setup-simulators",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: Number(process.env.SIM_WORKERS) || 1,
  reporter: [
    ["list"],
    [
      "html",
      {
        open: "never",
        outputFolder:
          process.env.PLAYWRIGHT_REPORT_DIR || "playwright-report/simulators",
      },
    ],
  ],
  outputDir: process.env.PLAYWRIGHT_OUTPUT_DIR || "test-results/simulators",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    trace: nodeStallsOnTraceArchives ? "off" : "retain-on-failure",
    screenshot: "only-on-failure",
    headless: process.env.HEADED !== "true",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});
