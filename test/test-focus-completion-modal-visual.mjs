import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const rootDir = resolve(fileURLToPath(import.meta.url), '../../');

test('Visual verification of Focus Mode SaaS completion modal across themes', async (t) => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });

  const previewCss = readFileSync(resolve(rootDir, 'site/preview.css'), 'utf8');
  const focusPlayerJs = readFileSync(resolve(rootDir, 'client/52c-focus-player.js'), 'utf8');

  const createPageHtml = (theme) => `<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
  <meta charset="utf-8">
  <style>
${previewCss}
  </style>
</head>
<body style="margin:0;padding:0;min-height:100vh;background:var(--bg);">
  <div id="testContainer"></div>
  <script>
${focusPlayerJs}
  </script>
</body>
</html>`;

  const themes = [
    { name: 'sky', file: 'docs/task-focus-completion-modal-screenshot-1-sky.png' },
    { name: 'dark', file: 'docs/task-focus-completion-modal-screenshot-2-dark.png' },
    { name: 'sand', file: 'docs/task-focus-completion-modal-screenshot-3-sand.png' }
  ];

  for (const th of themes) {
    await t.test(`Visual test for theme ${th.name}`, async () => {
      await page.setContent(createPageHtml(th.name));
      await page.waitForTimeout(100);

      // Open the completion modal
      await page.evaluate(() => {
        window.showFocusCompletionModal({
          correctCount: 2,
          totalCount: 2,
          pct: 100,
          passed: true,
          statusText: 'Passed (≥ 90%)'
        });
      });

      const modalLocator = page.locator('#focusCompletionModal');
      await modalLocator.waitFor({ state: 'visible', timeout: 5000 });

      // Verify layout & style properties
      const box = await modalLocator.boundingBox();
      assert.ok(box, 'Modal must have a valid bounding box');
      assert.ok(box.width >= 320 && box.width <= 460, `Modal width (${box.width}px) must be well-bounded around 440px`);
      assert.ok(box.height >= 260 && box.height <= 380, `Modal height (${box.height}px) must be compact and well-proportioned`);

      // Verify computed theme colors
      const styles = await modalLocator.evaluate(el => {
        const cs = window.getComputedStyle(el);
        const badge = window.getComputedStyle(el.querySelector('.status-badge'));
        const btn = window.getComputedStyle(el.querySelector('.btn-saas-primary'));
        return {
          borderRadius: cs.borderRadius,
          cardBg: cs.backgroundColor,
          badgeBg: badge.backgroundColor,
          badgeColor: badge.color,
          btnBg: btn.backgroundColor,
          btnColor: btn.color
        };
      });

      assert.equal(styles.borderRadius, '16px', 'Modal card must have 16px rounded corners');
      assert.ok(styles.cardBg && styles.cardBg !== 'rgba(0, 0, 0, 0)', 'Card background must be themed');
      assert.ok(styles.badgeBg && styles.badgeBg !== 'rgba(0, 0, 0, 0)', 'Badge background must be themed');
      assert.ok(styles.btnBg && styles.btnBg !== 'rgba(0, 0, 0, 0)', 'Primary button background must be themed');

      // Capture screenshot
      const shotPath = resolve(rootDir, th.file);
      await modalLocator.screenshot({ path: shotPath });
      assert.ok(existsSync(shotPath), `Screenshot must exist at ${th.file}`);

      // Test close interaction
      await page.locator('#focusCompletionContinue').click();
      await page.waitForTimeout(50);
      const isGone = await page.locator('#lmFocusCompletionOverlay').count();
      assert.equal(isGone, 0, 'Modal overlay must be removed after clicking Continue');
    });
  }

  await browser.close();
});
