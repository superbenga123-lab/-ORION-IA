import { test as base, type PlaywrightTestArgs, type PlaywrightWorkerArgs } from '@playwright/test';
import type { Page } from '@playwright/test';

interface ElectronFixtures {
  electronPage: Page;
}

export const test = base.extend<ElectronFixtures, PlaywrightWorkerArgs>({
  electronPage: async ({ playwright }, use) => {
    const browser = await playwright.chromium.connectOverCDP('http://localhost:9222');
    
    // Get the existing page from Electron (first page in the list)
    const pages = browser.contexts()[0]?.pages() || [];
    let page = pages[0];
    
    if (!page) {
      // If no page exists, create a new one
      const context = await browser.newContext();
      page = await context.newPage();
    }
    
    await use(page);
    
    // Don't close the browser as it's managed externally
  },
});

export { expect } from '@playwright/test';