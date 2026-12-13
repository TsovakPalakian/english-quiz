import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

const root=process.cwd();

test('Security tab markup and theme variables render cleanly across sky, dark, and sand themes',async()=>{
  const previewHtml=fs.readFileSync(path.join(root,'site/preview.html'),'utf8');
  const previewCss=fs.readFileSync(path.join(root,'site/preview.css'),'utf8');
  const coreJs=fs.readFileSync(path.join(root,'client/03-core.js'),'utf8');
  assert.match(previewHtml,/data-bug-tab="security"/);
  assert.match(coreJs,/\['done',\s*'feedback',\s*'telegram',\s*'security'\]\.includes\(bugTabBtn\.dataset\.bugTab\)/);
  assert.match(coreJs,/!\['feedback',\s*'telegram',\s*'security'\]\.includes\(bugTab\)/);

  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1060,height:760}});
    const backgrounds={};
    for(const theme of ['sky','dark','sand']){
      await page.setContent(`<!doctype html><html lang="en" data-theme="${theme}"><head><meta charset="utf-8"><style>${previewCss}
      body{margin:0;padding:24px;background:var(--bg);color:var(--ink);}
      </style></head><body>
        <section id="bugs" class="on" style="display:block;">
          <div class="steps saas-segmented" id="bugTabs">
            <button class="step" type="button" data-bug-tab="open">Active</button>
            <button class="step on" type="button" data-bug-tab="security">Security (1)</button>
          </div>
          <div id="bugList">
            <div class="sec-toolbar">
              <div class="sec-filters">
                <button class="sec-pill on" type="button" data-sec-cat="all">All (1)</button>
                <button class="sec-pill" type="button" data-sec-cat="origin_block">Origin block (1)</button>
              </div>
              <button class="btn ghost saas-btn" type="button" id="secShowResolvedBtn">Show resolved (0)</button>
            </div>
            <details class="bug-day" open>
              <summary><span>13 Dec 2026</span><small>1</small></summary>
              <div class="bug-day-list">
                <div class="bug-item">
                  <div class="day-row saas-card">
                    <button class="day" type="button" data-sec-row="abc" aria-expanded="true">
                      <span class="date saas-badge saas-badge-muted"><b>1</b><small>×2</small></span>
                      <b>POST /api/mcp/mcp</b>
                      <span class="label about saas-badge saas-badge-info">origin_block · 403 Invalid origin.</span>
                    </button>
                  </div>
                  <div class="bug-body">
                    <div class="sec-meta"><span>IP: 212.36.35.110</span><span>Country: GB</span><span>UA: mcp/1.0.0</span></div>
                    <pre class="bug-detail">{"method":"POST","url":"/api/mcp/mcp"}</pre>
                  </div>
                </div>
              </div>
            </details>
          </div>
        </section>
      </body></html>`);
      backgrounds[theme]=await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
      const pillBg=await page.evaluate(()=>getComputedStyle(document.querySelector('.sec-pill.on')).backgroundColor);
      const pillColor=await page.evaluate(()=>getComputedStyle(document.querySelector('.sec-pill.on')).color);
      assert.notEqual(pillBg,pillColor,`Active pill must have readable contrast in ${theme}`);
      assert.equal(await page.locator('[data-bug-tab="security"]').isVisible(),true);
      assert.equal(await page.locator('.bug-detail').isVisible(),true);
    }
    assert.notEqual(backgrounds.sky,backgrounds.dark,'Dark theme must not inherit Sky background');
    assert.notEqual(backgrounds.sky,backgrounds.sand,'Sand theme must not inherit Sky background');
  }finally{
    await browser.close();
  }
});
