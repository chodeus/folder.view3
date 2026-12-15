// node .github/scripts/add_folder_button_test.js — the Docker and VMs pages show one Add Folder button, FV3's, also when an
// older folder plugin's button is already there (npm ci in this folder first)
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { check, done, plugin } = require('./preview_pages_harness.js');

const JQUERY = fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8');
// The page's own inline script, as Unraid serves it: the block that adds the button
const pageScript = (file) => fs.readFileSync(path.join(plugin, file), 'utf8').match(/<script>\s*(\$\(document\)\.ready\([\s\S]*?)<\/script>/)[1];

const run = async (file, actions) => {
    const dom = new JSDOM(`<!doctype html><html><body>${actions}</body></html>`, { runScripts: 'outside-only' });
    const w = dom.window;
    w.eval(JQUERY);
    // jquery.i18n, a third-party plugin the page loads before this block
    w.$.fn.i18n = function () { return this; };
    w.eval(pageScript(file));
    await new Promise((r) => setTimeout(r, 50));
    return w.$('input[value="Add Folder"]').toArray().map((b) => `${b.className || 'other'}@${b.parentNode.className || 'body'}#${w.$(b).index()}`);
};

(async () => {
    for (const [file, add] of [['folder.view3.Docker.page', 'Add Container'], ['folder.view3.VMs.page', 'Add VM']]) {
        const page = file.replace(/^folder\.view3\.|\.page$/g, '');
        const stock = await run(file, `<div class="js-actions"><input type="button" value="${add}"></div>`);
        check(`${page}: one Add Folder button, first in the actions`, stock.join() === 'fv3-add-folder-btn@js-actions#0', stock);
        const old = await run(file, `<div class="js-actions"><input type="button" value="Add Folder"><input type="button" value="${add}"></div>`);
        check(`${page}: an older plugin's Add Folder button is replaced by FV3's`, old.join() === 'fv3-add-folder-btn@js-actions#0', old);
        const bare = await run(file, `<input type="button" value="${add}">`);
        check(`${page}: without the actions bar, the button goes before ${add}`, bare.join() === 'fv3-add-folder-btn@body#0', bare);
    }
    done();
})();
