// Each setting the CSS Tool shows for a page is read by a file that page loads, and has a default: one that no such file reads does nothing
'use strict';
const fs = require('fs');
const path = require('path');

const plugin = path.join(__dirname, '../../src/folder.view3/usr/local/emhttp/plugins/folder.view3');
const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
const names = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1]);

const loads = {};
for (const [page, file] of [['docker', 'Docker'], ['vm', 'VMs'], ['dashboard', 'Dashboard']]) {
    loads[page] = names(read(`folder.view3.${file}.page`), /\/plugins\/folder\.view3\/((?:styles|scripts)\/[\w./-]+\.(?:css|js))/g).map(read);
}
const tool = read('scripts/csstool.js');
const meta = tool.slice(tool.indexOf('const varMeta = {'), tool.indexOf('const presets = ['));
// Each setting and the pages it is shown for; one with none is shown once, under Global, and need not apply to every page
const shown = Object.fromEntries([...meta.matchAll(/^\s+'([a-z0-9-]+)': \{ type:(.*)$/gm)]
    .map(([, name, rest]) => [name, /pages: \[([^\]]*)\]/.exec(rest)?.[1].match(/[a-z]+/g)]));
const settings = Object.keys(shown);
const lib = read('server/lib.php');
const defaults = names(lib.slice(lib.indexOf('function readCssDefaults')).split('];')[0], /'([a-z0-9-]+)' =>/g);
const presets = [...new Set(names(tool.slice(tool.indexOf('const presets = [')).split('\n    ];')[0], /'((?:fv3|folder-view3)-[a-z0-9-]+)':/g))];

const reads = (page, name) => loads[page].some((text) => new RegExp(`var\\(--${name}[\\s,)]|getPropertyValue\\((['"\`])--${name}\\1`).test(text));
const unread = (name) => {
    if (shown[name]) return shown[name].filter((page) => !reads(page, name)).map((page) => `${name} on ${page}`);
    return Object.keys(loads).some((page) => reads(page, name)) ? [] : [`${name} on any page`];
};

let failed = 0;
const check = (what, wrong) => {
    if (wrong.length) failed++;
    console.log(`${wrong.length ? 'FAIL' : 'ok'}: ${what}${wrong.length ? `: ${wrong.join(', ')}` : ''}`);
};
const found = { settings: [settings.length, 40], 'preset values': [presets.length, 15], ...Object.fromEntries(Object.entries(loads).map(([page, files]) => [`files on ${page}`, [files.length, 5]])) };
check('there are settings, presets and page files to check', Object.entries(found).filter(([, [count, least]]) => count < least).map(([what, [count]]) => `only ${count} ${what}`));
check('every setting is read by a file its pages load', settings.flatMap(unread));
check('every setting has a default, and every default a setting', [...settings.filter((n) => !defaults.includes(n)), ...defaults.filter((n) => !settings.includes(n))]);
check('every value in a preset is a setting', presets.filter((name) => !settings.includes(name)));
process.exit(failed ? 1 : 0);
