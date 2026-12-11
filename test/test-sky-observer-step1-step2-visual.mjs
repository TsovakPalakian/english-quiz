import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { previewAuthStudio } from '../ops/preview-auth-studio.mjs';
import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));

test('Sky Observer Guide: Step 1 Compass and Step 2 Altitude Interactive Views', async (t) => {
  const preview = await previewAuthStudio();
  const browser = await launchChromium(chromium);

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(preview.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#authSky', { state: 'attached' });
    await page.waitForTimeout(300);

    const hasFindBtn = await page.evaluate(() => {
      const findBtn = document.querySelector('.auth-sky-find-action-btn');
      if (!findBtn) return false;
      findBtn.click();
      return true;
    });
    assert.equal(hasFindBtn, true, 'Find in Sky Tonight button must exist');
    await page.waitForSelector('#skyObserverModal.is-open');

    await t.test('1. Step 1 card opens Compass Bearing view with live orientation and back navigation', async () => {
      await page.click('.instrument-card[data-action="open-compass"]');
      await page.waitForSelector('.sky-obs-dialog-compass');

      const info = await page.evaluate(() => {
        const modal = document.getElementById('skyObserverModal');
        return {
          badge: modal.querySelector('.sky-obs-badge')?.textContent.trim() || '',
          hasCompassSvg: !!modal.querySelector('.compass-detail-svg'),
          hasSensorBtn: !!modal.querySelector('[data-action="toggle-live-compass"]'),
          infoCount: modal.querySelectorAll('.tilt-info-box').length,
          text: modal.textContent
        };
      });

      assert.equal(info.badge, 'STEP 1 · COMPASS BEARING (AZIMUTH)');
      assert.equal(info.hasCompassSvg, true, 'Large 16-sector compass SVG rendered');
      assert.equal(info.hasSensorBtn, true, 'Enable Live Compass button rendered');
      assert.equal(info.infoCount, 2, 'Two compass info cards rendered');
      assert.ok(info.text.includes('Azimuth Drift Tonight'), 'Azimuth Drift Tonight card present');
      assert.ok(info.text.includes('Quick Landmark Reference'), 'Quick Landmark Reference card present');

      // Activate live compass and dispatch synthetic deviceorientation event
      await page.click('[data-action="toggle-live-compass"]');
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        const ev = new Event('deviceorientation');
        Object.defineProperty(ev, 'alpha', { value: 185 });
        window.dispatchEvent(ev);
      });
      await page.waitForTimeout(180);

      const sensorActive = await page.evaluate(() => {
        const btn = document.querySelector('[data-action="toggle-live-compass"]');
        return btn ? btn.classList.contains('is-active') : false;
      });
      assert.equal(sensorActive, true, 'Live compass sensor button becomes active');

      // Return to 3-step guide
      await page.click('[data-action="back-guide"]');
      await page.waitForSelector('.sky-obs-instruments-grid');
    });

    await t.test('2. Step 2 card opens Altitude Angle view with 24h Visibility Arc and hand-rule guide', async () => {
      await page.click('.instrument-card[data-action="open-altitude"]');
      await page.waitForSelector('.sky-obs-dialog-altitude');

      const info = await page.evaluate(() => {
        const modal = document.getElementById('skyObserverModal');
        return {
          badge: modal.querySelector('.sky-obs-badge')?.textContent.trim() || '',
          hasAltSvg: !!modal.querySelector('.altitude-detail-svg'),
          hasArcSvg: !!modal.querySelector('.visibility-arc-svg'),
          hasSensorBtn: !!modal.querySelector('[data-action="toggle-live-elevation"]'),
          infoCount: modal.querySelectorAll('.tilt-info-box').length,
          text: modal.textContent
        };
      });

      assert.equal(info.badge, 'STEP 2 · ALTITUDE ANGLE (HORIZON)');
      assert.equal(info.hasAltSvg, true, 'Large altitude quadrant SVG rendered');
      assert.equal(info.hasArcSvg, true, '24h Visibility Arc SVG rendered');
      assert.equal(info.hasSensorBtn, true, 'Measure Elevation button rendered');
      assert.equal(info.infoCount, 2, 'Two altitude info cards rendered');
      assert.ok(info.text.includes("Tonight's 24h Visibility Arc"), '24h Visibility Arc header present');
      assert.ok(info.text.includes('Hand-Rule Sky Measure'), 'Hand-Rule Sky Measure card present');
      assert.ok(info.text.includes('Atmospheric Clarity'), 'Atmospheric Clarity card present');

      // Activate live inclinometer and dispatch synthetic deviceorientation beta
      await page.click('[data-action="toggle-live-elevation"]');
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        const ev = new Event('deviceorientation');
        Object.defineProperty(ev, 'beta', { value: 45 });
        window.dispatchEvent(ev);
      });
      await page.waitForTimeout(180);

      const sensorActive = await page.evaluate(() => {
        const btn = document.querySelector('[data-action="toggle-live-elevation"]');
        return btn ? btn.classList.contains('is-active') : false;
      });
      assert.equal(sensorActive, true, 'Live elevation inclinometer button becomes active');

      await page.click('.sky-obs-footer [data-action="back-guide"]');
      await page.waitForSelector('.sky-obs-instruments-grid');
    });
  } finally {
    await browser.close();
    await preview.close();
  }
});
