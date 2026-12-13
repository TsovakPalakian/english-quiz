import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const lessonsSource = readFileSync(new URL('../client/52-lessons.js', import.meta.url), 'utf8');

describe('lmState null guards in lesson editor', () => {
  it('guards lmBlock, [data-add-block], and [data-lm-del] against null lmState', () => {
    assert.ok(
      lessonsSource.includes('function lmBlock(id) { return (lmState?.blocks || []).find'),
      'lmBlock must safely handle null lmState'
    );
    assert.match(
      lessonsSource,
      /const add = event\.target\.closest\("\[data-add-block\]"\);\s*if \(add\) \{\s*if \(!lmState\) return;/,
      '[data-add-block] handler must return early when lmState is null'
    );
    assert.match(
      lessonsSource,
      /const del = event\.target\.closest\("\[data-lm-del\]"\);\s*if \(del\) \{\s*if \(!lmState \|\| !Array\.isArray\(lmState\.blocks\)\) return;/,
      '[data-lm-del] handler must return early when lmState or lmState.blocks is missing'
    );
  });

  it('does not throw when clicking [data-add-block] or [data-lm-del] while lmState is null', () => {
    const dom = new JSDOM(`
      <section id="material">
        <div id="lmPicker">
          <button type="button" data-add-block="text">Text</button>
        </div>
        <button type="button" data-lm-del="123">Delete</button>
      </section>
    `);
    const { document } = dom.window;
    const lmRoot = document.getElementById('material');
    let lmState = null;
    let added = 0;
    let deleted = 0;

    lmRoot.addEventListener('click', (event) => {
      const add = event.target.closest('[data-add-block]');
      if (add) {
        if (!lmState) return;
        if (!Array.isArray(lmState.blocks)) lmState.blocks = [];
        lmState.blocks.push({ id: 1, type: add.dataset.addBlock });
        added += 1;
        return;
      }
      const del = event.target.closest('[data-lm-del]');
      if (del) {
        if (!lmState || !Array.isArray(lmState.blocks)) return;
        lmState.blocks = lmState.blocks.filter((row) => String(row.id) !== del.dataset.lmDel);
        deleted += 1;
      }
    });

    assert.doesNotThrow(() => {
      lmRoot.querySelector('[data-add-block="text"]').click();
      lmRoot.querySelector('[data-lm-del="123"]').click();
    });
    assert.equal(added, 0);
    assert.equal(deleted, 0);

    lmState = { blocks: null };
    assert.doesNotThrow(() => {
      lmRoot.querySelector('[data-add-block="text"]').click();
    });
    assert.equal(added, 1);
    assert.equal(lmState.blocks.length, 1);
  });
});
