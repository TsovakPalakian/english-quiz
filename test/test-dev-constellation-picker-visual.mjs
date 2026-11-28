import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { previewAuthStudio } from '../ops/preview-auth-studio.mjs';
import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));

test('Developer Constellation Picker - Layout, 2-Column Fitting, Trilingual Labels & Scrollbar', async (t) => {
  const preview = await previewAuthStudio();
  let browser;

  try {
    browser = await launchChromium(chromium);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(preview.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#authSky', { state: 'attached' });

    // Open developer dialog
    await page.evaluate(() => {
      const dialog = document.getElementById('devConstellationPicker');
      if (dialog && !dialog.open) {
        dialog.showModal();
      }
    });

    await page.waitForSelector('#devConstellationPicker[open]', { state: 'visible' });

    await t.test('2 columns fitting without horizontal overflow', async () => {
      const layout = await page.evaluate(() => {
        const dialog = document.getElementById('devConstellationPicker');
        const grid = dialog.querySelector('.dev-picker-grid');
        const cards = [...grid.querySelectorAll('.dev-con-card')];
        const computedGrid = window.getComputedStyle(grid);
        const colTemplate = computedGrid.gridTemplateColumns;
        const cols = colTemplate.split(' ').filter(Boolean);

        return {
          dialogWidth: dialog.getBoundingClientRect().width,
          gridClientWidth: grid.clientWidth,
          gridScrollWidth: grid.scrollWidth,
          gridClientHeight: grid.clientHeight,
          gridScrollHeight: grid.scrollHeight,
          columnCount: cols.length,
          totalCards: cards.length,
          hasHorizontalOverflow: grid.scrollWidth > grid.clientWidth
        };
      });

      assert.equal(layout.hasHorizontalOverflow, false, 'Grid must have zero horizontal overflow (scrollWidth === clientWidth)');
      assert.equal(layout.columnCount, 2, 'Grid must have exactly 2 columns');
      assert.equal(layout.totalCards, 88, 'Catalog must contain 88 constellations');
      assert.equal(layout.gridClientHeight, 456, 'Grid height must be 456px');
      assert.ok(layout.gridScrollHeight > layout.gridClientHeight, 'Grid must be vertically scrollable');
    });

    await t.test('Permanent vertical scrollbar is enabled and styled', async () => {
      const scrollbarStyles = await page.evaluate(() => {
        const grid = document.querySelector('#devConstellationPicker .dev-picker-grid');
        const cs = window.getComputedStyle(grid);
        return {
          overflowX: cs.overflowX,
          overflowY: cs.overflowY,
          scrollbarWidth: cs.scrollbarWidth
        };
      });

      assert.equal(scrollbarStyles.overflowY, 'scroll', 'overflow-y must be explicitly set to scroll');
      assert.equal(scrollbarStyles.overflowX, 'hidden', 'overflow-x must be hidden');
      assert.equal(scrollbarStyles.scrollbarWidth, 'thin', 'scrollbar-width must be thin');
    });

    await t.test('Trilingual card format (Abbreviation, Latin title, Russian + English subtitle)', async () => {
      const firstCard = await page.evaluate(() => {
        const card = document.querySelector('#devConstellationPicker .dev-con-card[data-abbr="And"]');
        if (!card) return null;
        return {
          abbr: card.querySelector('.dev-con-abbr')?.textContent?.trim(),
          name: card.querySelector('.dev-con-name')?.textContent?.trim(),
          sub: card.querySelector('.dev-con-sub')?.textContent?.trim()
        };
      });

      assert.ok(firstCard, 'Andromeda card exists');
      assert.equal(firstCard.abbr, 'And', 'Badge is And');
      assert.equal(firstCard.name, 'Andromeda', 'Card title is pure Latin name Andromeda');
      assert.equal(firstCard.sub, 'Андромеда · Daughter of Cepheus', 'Card subtitle contains Russian translation and English meaning');
      assert.equal(firstCard.sub.includes('sq deg'), false, 'Clutter square degrees removed');
      assert.equal(firstCard.sub.includes('NQ1'), false, 'Clutter quadrant removed');
    });

    await t.test('Live filter narrows cards down without column breakage', async () => {
      const filterResult = await page.evaluate(() => {
        const input = document.querySelector('#devConstellationPicker .dev-picker-search');
        input.value = 'orion';
        input.dispatchEvent(new Event('input', { bubbles: true }));

        const cards = [...document.querySelectorAll('#devConstellationPicker .dev-con-card')];
        const visible = cards.filter(c => !c.hidden);
        const empty = document.querySelector('#devConstellationPicker .dev-picker-empty');

        return {
          visibleCount: visible.length,
          visibleAbbr: visible[0]?.dataset?.abbr,
          emptyHidden: empty.hidden
        };
      });

      assert.equal(filterResult.visibleCount, 1, 'Only 1 card matches Orion');
      assert.equal(filterResult.visibleAbbr, 'Ori', 'Matching card is Ori');
      assert.equal(filterResult.emptyHidden, true, 'Empty state is hidden');

      // Clear search
      await page.evaluate(() => {
        const clearBtn = document.querySelector('#devConstellationPicker .dev-picker-clear');
        clearBtn.click();
      });

      const restoredCount = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('#devConstellationPicker .dev-con-card')];
        return cards.filter(c => !c.hidden).length;
      });

      assert.equal(restoredCount, 88, 'Clearing search restores 88 cards');
    });

    await t.test('Multi-theme visual fidelity across sky, dark and sand themes', async () => {
      for (const theme of ['sky', 'dark', 'sand']) {
        const themeFidelity = await page.evaluate((th) => {
          document.documentElement.setAttribute('data-theme', th);
          const dialog = document.getElementById('devConstellationPicker');
          const grid = dialog.querySelector('.dev-picker-grid');
          return {
            theme: th,
            gridScrollWidth: grid.scrollWidth,
            gridClientWidth: grid.clientWidth,
            isOverflowing: grid.scrollWidth > grid.clientWidth
          };
        }, theme);

        assert.equal(themeFidelity.isOverflowing, false, `No overflow in theme ${theme}`);
      }
    });

  } finally {
    if (browser) await browser.close();
    if (preview && preview.close) await preview.close();
  }
});
