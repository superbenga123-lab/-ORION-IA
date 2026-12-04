import { test, expect } from './electron-setup';

test.describe('ORION IA Electron App', () => {
  test('should launch and show main window', async ({ electronPage }) => {
    // Wait for the app to load
    await electronPage.waitForLoadState('domcontentloaded');
    
    // Take initial screenshot
    await electronPage.screenshot({ path: 'e2e/screenshots/01-initial-load.png', fullPage: true });
    
    // Check if window is visible
    await expect(electronPage.locator('body')).toBeVisible();
    
    // Check console for errors
    const errors: string[] = [];
    electronPage.on('console', msg => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });
    
    // Wait a bit for app to fully load
    await electronPage.waitForTimeout(3000);
    
    // Take screenshot after load
    await electronPage.screenshot({ path: 'e2e/screenshots/02-after-load.png', fullPage: true });
    
    // Check for console errors
    if (errors.length > 0) {
      console.log('Console errors:', errors);
    }
    
    // Basic assertion - app should be loaded
    expect(errors.length).toBe(0);
  });

  test('should have main UI elements', async ({ electronPage }) => {
    await electronPage.waitForLoadState('domcontentloaded');
    await electronPage.waitForTimeout(2000);
    
    // Check for main UI containers
    const appContainer = electronPage.locator('#app, .app, [data-app], main, .main');
    await expect(appContainer.first()).toBeVisible({ timeout: 10000 });
    
    await electronPage.screenshot({ path: 'e2e/screenshots/03-ui-elements.png', fullPage: true });
  });

  test('should handle basic interaction', async ({ electronPage }) => {
    await electronPage.waitForLoadState('domcontentloaded');
    await electronPage.waitForTimeout(2000);
    
    // Try to find and click a button
    const buttons = electronPage.locator('button, [role="button"], .btn, [data-testid*="button"]');
    const count = await buttons.count();
    
    if (count > 0) {
      await buttons.first().click();
      await electronPage.waitForTimeout(1000);
      await electronPage.screenshot({ path: 'e2e/screenshots/04-button-click.png', fullPage: true });
    }
    
    // Test keyboard navigation
    await electronPage.keyboard.press('Tab');
    await electronPage.waitForTimeout(500);
    await electronPage.screenshot({ path: 'e2e/screenshots/05-tab-navigation.png', fullPage: true });
  });

  test('should be responsive', async ({ electronPage }) => {
    await electronPage.waitForLoadState('domcontentloaded');
    await electronPage.waitForTimeout(2000);
    
    // Test different viewport sizes
    await test.step('Desktop (1920x1080)', async () => {
      await electronPage.setViewportSize({ width: 1920, height: 1080 });
      await electronPage.waitForTimeout(500);
      await electronPage.screenshot({ path: 'e2e/screenshots/06-desktop.png', fullPage: true });
    });
    
    await test.step('Tablet (768x1024)', async () => {
      await electronPage.setViewportSize({ width: 768, height: 1024 });
      await electronPage.waitForTimeout(500);
      await electronPage.screenshot({ path: 'e2e/screenshots/07-tablet.png', fullPage: true });
    });
    
    await test.step('Mobile (375x667)', async () => {
      await electronPage.setViewportSize({ width: 375, height: 667 });
      await electronPage.waitForTimeout(500);
      await electronPage.screenshot({ path: 'e2e/screenshots/08-mobile.png', fullPage: true });
    });
    
    // Reset to desktop
    await electronPage.setViewportSize({ width: 1920, height: 1080 });
  });
});