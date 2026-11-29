import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));

test('Static token assertion: root overscroll-behavior-y is none in CSS bundles', () => {
  const siteCss = fs.readFileSync('site/preview.css', 'utf8');
  const rootCss = fs.readFileSync('preview.css', 'utf8');
  const builtCss = fs.readFileSync('rollback/production-assets/preview.css', 'utf8');

  assert.match(siteCss, /html\s*\{[^}]*overscroll-behavior-y:\s*none;/, 'site/preview.css sets overscroll-behavior-y: none on html');
  assert.match(rootCss, /html\s*\{[^}]*overscroll-behavior-y:\s*none;/, 'preview.css sets overscroll-behavior-y: none on html');
  assert.match(builtCss, /html\s*\{[^}]*overscroll-behavior-y:\s*none;/, 'rollback/production-assets/preview.css sets overscroll-behavior-y: none on html');
});

test('Static token assertion: photo themes apply background to root html', () => {
  const siteCss = fs.readFileSync('site/preview.css', 'utf8');
  const rootCss = fs.readFileSync('preview.css', 'utf8');
  const builtCss = fs.readFileSync('rollback/production-assets/preview.css', 'utf8');

  for (const [name, css] of [['site/preview.css', siteCss], ['preview.css', rootCss], ['rollback/production-assets/preview.css', builtCss]]) {
    const almondMatch = css.match(/html\[data-theme="almond"\][^{]*\{([^}]+)\}/);
    assert.ok(almondMatch, name + ' includes html[data-theme="almond"] selector');
    assert.match(almondMatch[1], /background-attachment:\s*fixed;/, name + ' includes background-attachment: fixed');
    assert.match(almondMatch[1], /background-size:\s*cover;/, name + ' includes background-size: cover');
  }
});

test('Visual & Computed Style Test: Playwright validates root background and overscroll behavior across themes', async () => {
  const browser = await launchChromium(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    const previewCss = fs.readFileSync('site/preview.css', 'utf8');

    for (const theme of ['almond', 'sky', 'dark', 'sand']) {
      const html = `<!DOCTYPE html>
      <html lang="en" data-theme="${theme}">
      <head>
        <meta charset="UTF-8">
        <style>
          ${previewCss}
        </style>
      </head>
      <body>
        <div class="shell">
          <div class="phone">
            <div class="wrap">
              <div class="card grow saas-card" style="padding: 24px;">
                <h2>Theme Test: ${theme}</h2>
                <span class="saas-badge saas-badge-info">In progress</span>
              </div>
              <footer class="site-copyright">© 2026 Lumiscia. All rights reserved.</footer>
            </div>
          </div>
        </div>
      </body>
      </html>`;

      await page.setContent(html);

      const computed = await page.evaluate(() => {
        const docEl = document.documentElement;
        const body = document.body;
        const htmlStyle = getComputedStyle(docEl);
        const bodyStyle = getComputedStyle(body);

        return {
          overscrollBehaviorY: htmlStyle.overscrollBehaviorY,
          htmlBgImage: htmlStyle.backgroundImage,
          bodyBgImage: bodyStyle.backgroundImage,
          htmlBgColor: htmlStyle.backgroundColor,
          bodyBgColor: bodyStyle.backgroundColor
        };
      });

      assert.equal(computed.overscrollBehaviorY, 'none', 'Theme ' + theme + ' has overscrollBehaviorY === none on html');

      if (theme === 'almond') {
        assert.match(computed.htmlBgImage, /almond-blossom\.jpg/, 'Almond theme html backgroundImage has almond-blossom.jpg');
        assert.match(computed.bodyBgImage, /almond-blossom\.jpg/, 'Almond theme body backgroundImage has almond-blossom.jpg');
      }
    }
  } finally {
    await browser.close();
  }
});
