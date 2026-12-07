import { defineConfig } from '@playwright/test';

export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  use: { trace: 'retain-on-failure' },
  testDir: './tests-phone',
  projects: [320, 375, 430].map((width) => ({
    name: `phone-${width}`,
    use: {
      browserName: 'chromium',
      viewport: { width, height: 740 },
      isMobile: true,
      hasTouch: true,
      colorScheme: 'light',
    },
  })),
});
