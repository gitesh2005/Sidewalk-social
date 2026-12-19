import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'./tests',
  timeout:30000,
  workers:1,
  use:{baseURL:'http://127.0.0.1:5175',headless:true,launchOptions:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}},
  webServer:{command:'npm run dev -- --host 127.0.0.1 --port 5175 --strictPort',url:'http://127.0.0.1:5175',reuseExistingServer:!process.env.CI,timeout:30000},
  reporter:'list'
});
