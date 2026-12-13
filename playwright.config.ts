import {defineConfig} from '@playwright/test'
export default defineConfig({
testDir:'tests',testMatch:'**/*.spec.ts',timeout:15000,workers:1, use:{channel:process.env.BROWSER_CHANNEL || 'chrome',baseURL:'http://127.0.0.1:4173',locale:'en-US'},
webServer:{command:'npm run preview -- --host 127.0.0.1 --strictPort',port:4173}
})
