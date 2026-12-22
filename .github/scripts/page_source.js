// Pieces of the plugin's page source for tests that run them without a page. No dependencies: CI runs some of these tests before npm ci
'use strict';
const fs = require('fs');
const path = require('path');

// One top-level `window.<name> = …` statement (one line, or up to the first closing line at its own indent)
const lift = (plugin, rel, name) => {
    const lines = fs.readFileSync(path.join(plugin, rel), 'utf8').split('\n');
    const start = lines.findIndex((l) => l.trimStart().startsWith(`window.${name} = `));
    if (start < 0) throw new Error(`${rel}: window.${name} not found`);
    if (lines[start].trimEnd().endsWith(';')) return lines[start];
    const indent = lines[start].match(/^\s*/)[0];
    const end = lines.findIndex((l, i) => i > start && l === `${indent}};`);
    return lines.slice(start, end + 1).join('\n');
};
// script.php's folder matcher (fv3MatchSource, fv3MatchFacts, fv3FolderMatcher), ready to run
const matchHelpers = (plugin) => ['fv3MatchSource', 'fv3MatchFacts', 'fv3FolderMatcher'].map((n) => lift(plugin, 'langs/script.php', n)).join('\n');

module.exports = { lift, matchHelpers };
