import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { previewAuthStudio } from '../ops/preview-auth-studio.mjs';
import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));

test('Sky Observer Guide: List Scroll, Sky Tilt View, and Pure Constellation Mode', async (t) => {
  const preview = await previewAuthStudio();
  const browser = await launchChromium(chromium);

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(preview.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#authSky', { state: 'attached' });
    await page.waitForTimeout(300);

    // Open Real Sky Observer Guide via the constellation inspector Find button
    const hasFindBtn = await page.evaluate(() => {
      const findBtn = document.querySelector('.auth-sky-find-action-btn');
      if (!findBtn) return false;
      findBtn.click();
      return true;
    });
    assert.equal(hasFindBtn, true, 'Find in Sky Tonight button must exist');
    await page.waitForSelector('#skyObserverModal.is-open');

    await t.test('1. Visible Now in Sky constellation list scrolls with mouse wheel', async () => {
      await page.click('.sky-tab-btn[data-tab="visible"]');
      await page.waitForSelector('.visible-constellations-grid');

      const box = await page.locator('.visible-constellations-grid').boundingBox();
      assert.ok(box && box.height > 100, 'Visible constellations grid has visible height');

      const before = await page.evaluate(() => {
        const grid = document.querySelector('.visible-constellations-grid');
        return { scrollTop: grid.scrollTop, scrollHeight: grid.scrollHeight, clientHeight: grid.clientHeight };
      });
      assert.ok(before.scrollHeight > before.clientHeight, 'Constellation list overflows vertically and needs scrolling');

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 240);
      await page.waitForFunction(
        (prev) => (document.querySelector('.visible-constellations-grid')?.scrollTop || 0) > prev,
        before.scrollTop,
        { timeout: 3000 }
      );

      const afterScrollTop = await page.evaluate(() => document.querySelector('.visible-constellations-grid').scrollTop);
      assert.ok(afterScrollTop > before.scrollTop, `Expected scrollTop to increase (before=${before.scrollTop}, after=${afterScrollTop})`);
    });

    await t.test('2. Clicking Step 3 card opens Constellation Sky Tilt view in place', async () => {
      await page.click('.sky-tab-btn[data-tab="target"]');
      await page.waitForSelector('.instrument-card[data-action="open-tilt"]');
      await page.click('.instrument-card[data-action="open-tilt"]');
      await page.waitForSelector('.sky-obs-dialog-tilt');

      const tiltInfo = await page.evaluate(() => {
        const modal = document.getElementById('skyObserverModal');
        const badge = modal.querySelector('.sky-obs-badge')?.textContent.trim() || '';
        const heading = modal.querySelector('.sky-obs-heading')?.textContent.trim() || '';
        const hasBackBtn = !!modal.querySelector('[data-action="back-guide"]');
        const hasTrigger = !!modal.querySelector('.tilt-figure-trigger[data-action="open-pure-sky"]');
        const hasInfoBoxes = modal.querySelectorAll('.tilt-info-box').length === 2;
        return { badge, heading, hasBackBtn, hasTrigger, hasInfoBoxes };
      });

      assert.equal(tiltInfo.badge, 'STEP 3 · CONSTELLATION SKY TILT');
      assert.ok(tiltInfo.heading.startsWith('Shape of '), 'Tilt heading starts with "Shape of "');
      assert.equal(tiltInfo.hasBackBtn, true, 'Back to 3-Step Guide button exists');
      assert.equal(tiltInfo.hasTrigger, true, 'Clickable constellation diagram trigger exists');
      assert.equal(tiltInfo.hasInfoBoxes, true, 'Two orientation info cards exist');
    });

    await t.test('3. Clicking constellation diagram opens pure login-sky view with links and returns to Sky Tilt', async () => {
      await page.click('.tilt-figure-trigger[data-action="open-pure-sky"]');
      await page.waitForSelector('body.sky-pure-constellation');
      await page.waitForTimeout(250);

      const pureState = await page.evaluate(() => {
        const modal = document.getElementById('skyObserverModal');
        const backBtn = document.getElementById('skyPureBackBtn');
        const canvas = document.getElementById('authSky');
        const landmarks = [...document.querySelectorAll('.auth-sky-landmark:not([hidden]), .auth-sky-title:not([hidden])')];
        const hasTitleLink = landmarks.some(el => el.classList.contains('auth-sky-title') && el.href.includes('go-astronomy.com'));
        const hasStarLink = landmarks.some(el => !el.classList.contains('auth-sky-title') && el.href.includes('simbad.cds.unistra.fr'));
        return {
          bodyHasClass: document.body.classList.contains('sky-pure-constellation'),
          modalHidden: modal.hidden,
          backBtnVisible: !backBtn.hidden,
          skyFrozen: canvas.dataset.skyFrozen,
          landmarkCount: landmarks.length,
          hasTitleLink,
          hasStarLink
        };
      });

      assert.equal(pureState.bodyHasClass, true, 'Body enters sky-pure-constellation mode');
      assert.equal(pureState.modalHidden, true, 'Observer modal is hidden in pure view');
      assert.equal(pureState.backBtnVisible, true, 'Pure view close button is visible');
      assert.equal(pureState.skyFrozen, 'true', 'Sky canvas is frozen on target constellation');
      assert.ok(pureState.landmarkCount >= 1, 'Constellation/star landmark links are rendered');
      assert.equal(pureState.hasTitleLink, true, 'Constellation link to Go-Astronomy is present');
      assert.equal(pureState.hasStarLink, true, 'Star link to SIMBAD is present');

      // Exit pure constellation mode back to Step 3 · Constellation Sky Tilt
      await page.click('#skyPureBackBtn');
      await page.waitForSelector('.sky-obs-dialog-tilt');

      const returned = await page.evaluate(() => ({
        bodyHasClass: document.body.classList.contains('sky-pure-constellation'),
        modalOpen: !document.getElementById('skyObserverModal').hidden,
        isTiltView: !!document.querySelector('.sky-obs-dialog-tilt')
      }));

      assert.equal(returned.bodyHasClass, false, 'Exited sky-pure-constellation mode');
      assert.equal(returned.modalOpen, true, 'Observer modal reopened');
      assert.equal(returned.isTiltView, true, 'Returned directly to Step 3 · Constellation Sky Tilt view');
    });
  } finally {
    await browser.close();
    await preview.close();
  }
});
