// Pieces of the plugin's page source for tests that run them without a page. No dependencies: CI runs some of these tests before npm ci
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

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
// The folder-rule presets as script.php prints them, from lib.rules.php run by the PHP CLI
const rulePresets = (plugin) => execFileSync('php', ['-r', 'require $argv[1]; echo json_encode(fv3_rule_presets());', path.join(plugin, 'server/lib.rules.php')], { encoding: 'utf8' });
// script.php's folder-rule helpers (fv3RulePresets, fv3RuleFacts, fv3FolderMatcher), ready to run
const ruleHelpers = (plugin) => ['fv3RulePresets', 'fv3RuleFacts', 'fv3FolderMatcher'].map((n) => lift(plugin, 'langs/script.php', n)).join('\n')
    .replace('<?= json_encode(fv3_rule_presets()) ?>', () => rulePresets(plugin));

module.exports = { lift, rulePresets, ruleHelpers };
