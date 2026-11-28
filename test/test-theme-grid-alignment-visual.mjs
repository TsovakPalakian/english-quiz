import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import playwright from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));

test('Theme grid alignment and 4-column distribution integrity', async (t) => {
  const css = readFileSync(resolve(root, 'site/preview.css'), 'utf8') + '\n' +
              readFileSync(resolve(root, 'production/chat.css'), 'utf8');

  // Verify CSS properties directly
  assert.ok(css.includes('.theme-seg'), 'theme-seg selector exists');
  assert.ok(!css.includes('.theme-seg {\n  display: flex;\n  flex-wrap: wrap;'), 'theme-seg flex-wrap override is removed');

  const browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await context.newPage();

  // Load preview HTML
  const themesCode = readFileSync(resolve(root, 'client/02-themes.js'), 'utf8');
  const themesMatch = themesCode.match(/const THEMES = (\[[\s\S]*?\]);/);
  const THEMES = eval(themesMatch[1]);

  function themeNameHtml(name) {
    const parts = name.split(' - ');
    if (parts.length < 2) return parts[0];
    return parts[0] + '<span class="theme-sub">' + parts[1] + '</span>';
  }

  const buttons = THEMES.map(row =>
    '<button type="button" data-th="' + row[0] + '"' + (row[0] === 'almond' ? ' aria-pressed="true"' : '') + '>' +
    '<span class="sw" style="background:' + row[2] + '"><i style="background:' + row[3] + '"></i><b style="background:' + row[4] + '"></b></span>' +
    '<span class="theme-name">' + themeNameHtml(row[1]) + '</span></button>'
  ).join('');

  await t.test('Settings dialog theme grid has strict 4 columns and Mint in row 1', async () => {
    await page.setContent(`
      <!DOCTYPE html>
      <html lang="en" data-theme="sky">
      <head>
        <meta charset="UTF-8" />
        <style>
          ${css}
          body { margin: 0; padding: 20px; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
          .chat-dialog.user-settings { width: 380px; margin: 0 auto; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; }
        </style>
      </head>
      <body>
        <div class="chat-dialog user-settings">
          <div class="chat-settings-content">
            <div id="themes">
              <div class="card">
                <div class="theme-seg" data-theme-seg>
                  ${buttons}
                </div>
              </div>
            </div>
          </div>
        </div>
      </body>
      </html>
    `);

    const result = await page.evaluate(() => {
      const seg = document.querySelector('.user-settings [data-theme-seg]');
      const comp = window.getComputedStyle(seg);
      const btns = Array.from(seg.querySelectorAll('button[data-th]'));

      const rowsMap = new Map();
      btns.forEach(b => {
        const top = Math.round(b.getBoundingClientRect().top);
        if (!rowsMap.has(top)) rowsMap.set(top, []);
        rowsMap.get(top).push({
          id: b.dataset.th,
          left: Math.round(b.getBoundingClientRect().left),
          width: Math.round(b.getBoundingClientRect().width)
        });
      });

      return {
        display: comp.display,
        gridTemplateColumns: comp.gridTemplateColumns,
        rows: Array.from(rowsMap.values())
      };
    });

    assert.equal(result.display, 'grid', 'Container must be display: grid');
    assert.ok(result.rows.length > 5, 'Must have multiple rows');

    // First row MUST have 4 items: almond, light, grey, mint
    const row1 = result.rows[0];
    assert.equal(row1.length, 4, 'Row 1 must contain exactly 4 items');
    assert.equal(row1[0].id, 'almond', 'Item 1 in row 1 is almond');
    assert.equal(row1[1].id, 'light', 'Item 2 in row 1 is light');
    assert.equal(row1[2].id, 'grey', 'Item 3 in row 1 is grey');
    assert.equal(row1[3].id, 'mint', 'Item 4 in row 1 is mint (fixed wrap defect)');

    // Row 2 MUST have 4 items: lavender, sand, dusk, graphite
    const row2 = result.rows[1];
    assert.equal(row2.length, 4, 'Row 2 must contain exactly 4 items');
    assert.equal(row2[0].id, 'lavender', 'Item 1 in row 2 is lavender');
    assert.equal(row2[1].id, 'sand', 'Item 2 in row 2 is sand');
    assert.equal(row2[2].id, 'dusk', 'Item 3 in row 2 is dusk');
    assert.equal(row2[3].id, 'graphite', 'Item 4 in row 2 is graphite');

    // Vertical alignment verification: column X in row 1 must align with column X in row 2
    for (let c = 0; c < 4; c++) {
      assert.equal(row1[c].left, row2[c].left, `Column ${c + 1} left alignment must match across rows`);
      assert.equal(row1[c].width, row2[c].width, `Column ${c + 1} width must match across rows`);
    }
  });

  await t.test('Full page theme catalogue renders uniform grid columns without wrap distortion', async () => {
    await page.setContent(`
      <!DOCTYPE html>
      <html lang="en" data-theme="sky">
      <head>
        <meta charset="UTF-8" />
        <style>
          ${css}
          body { margin: 0; padding: 24px; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
          #themes { max-width: 900px; margin: 0 auto; }
        </style>
      </head>
      <body>
        <section id="themes">
          <div class="card saas-card">
            <div class="theme-seg" data-theme-seg>
              ${buttons}
            </div>
          </div>
        </section>
      </body>
      </html>
    `);

    const result = await page.evaluate(() => {
      const seg = document.querySelector('#themes [data-theme-seg]');
      const comp = window.getComputedStyle(seg);
      const btns = Array.from(seg.querySelectorAll('button[data-th]'));

      const widths = btns.map(b => Math.round(b.getBoundingClientRect().width));
      const firstRowTop = Math.round(btns[0].getBoundingClientRect().top);
      const firstRow = btns.filter(b => Math.round(b.getBoundingClientRect().top) === firstRowTop);

      return {
        display: comp.display,
        minWidth: Math.min(...widths),
        maxWidth: Math.max(...widths),
        firstRowCount: firstRow.length
      };
    });

    assert.equal(result.display, 'grid', 'Full page container must be display: grid');
    assert.ok(result.firstRowCount >= 4, 'Full page first row must contain at least 4 items');
    assert.equal(result.minWidth, result.maxWidth, 'All grid items in catalogue must have identical width');
  });

  await t.test('Visual verification across Sky, Dark, Sand themes', async () => {
    for (const theme of ['sky', 'dark', 'sand']) {
      await page.setContent(`
        <!DOCTYPE html>
        <html lang="en" data-theme="${theme}">
        <head>
          <meta charset="UTF-8" />
          <style>
            ${css}
            body { margin: 0; padding: 20px; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
            .preview-box { width: 380px; margin: 0 auto; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; box-sizing: border-box; }
          </style>
        </head>
        <body>
          <div class="preview-box">
            <div class="user-settings">
              <div class="theme-seg" data-theme-seg>
                ${buttons.slice(0, 5000)}
              </div>
            </div>
          </div>
        </body>
        </html>
      `);

      const path = resolve(root, `docs/task-theme-grid-verified-${theme}.png`);
      await page.locator('.preview-box').screenshot({ path });
      assert.ok(readFileSync(path).length > 1000, `Screenshot for ${theme} must be created and non-empty`);
    }
  });

  await browser.close();
});
