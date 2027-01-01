# AGENTS.md

Rules for an AI coding agent that works on FolderView3, and for the person who runs it. Code written by hand follows
the same rules. Where a change goes and how it is reviewed is in [CONTRIBUTING.md](CONTRIBUTING.md).

FolderView3 is an Unraid plugin: PHP for Unraid's web interface, JavaScript, CSS and a `.plg` manifest. It changes
Unraid's Docker, VM and Dashboard pages on other people's servers, on Unraid 7.0.0 up to the newest release.

## The pull request goes to `beta`

- Start your branch from this repository's `beta`, and open the pull request against `beta`.
- A fork that GitHub made with its default option has only `main`. There, take `beta` from this repository: `git fetch
  https://github.com/chodeus/folder.view3 beta`, then `git switch -c <your-branch> FETCH_HEAD`.
- GitHub offers `main` as the base, because `main` is the default branch. Change the base to `beta`.
- This repository is a fork itself, and GitHub's base menu also lists the project it came from. The base repository
  must be `chodeus/folder.view3`.
- `main` is the stable channel. A release moves `beta` into it.

## Before you write

- Read the code you are going to change, and the code that calls it.
- Do not write an Unraid function, file, script, page field or CSS class from memory. Find it in
  [unraid/webgui](https://github.com/unraid/webgui) at tag `7.0.0` and at the newest tag, and use only what both have.
- Read the rules for the files you change in [.coderabbit.yaml](.coderabbit.yaml), under `path_instructions`. The
  review of your pull request applies them.
- Make one change. Leave the code that the change does not need as it is: no reformatting, no renaming, no tidying.
- Keep a pull request under about 400 changed lines. Split a larger change into pull requests that each work alone.

## Comments

Add a comment only where a reader would otherwise make a mistake.

- A comment is one or two lines. A docstring is one line.
- It warns about a trap, or it points to related code. It does not say what the next line does, why you chose this
  way, or what the code was before.
- No banners, no section dividers, no `TODO`.
- A longer reason goes in the pull request text, not in the code.

```js
// Bad: it says what the code says
// Loop over the folders and add each one to the page

// Good: it warns about a trap
// Unraid 7.0 to 7.2 do not read the token from a header: send it as a field too
```

A comment, help text, label or test name that does not match the code is a bug. Check each one that you add or change.

## Code

`.coderabbit.yaml` has the rules for each path. The ones that most changes meet:

- PHP has no Composer and no autoloader.
- Validate every request value before you use it. Every argument of an outside command goes through `escapeshellarg`.
- Text that a page shows goes through `escapeHtml()` first.
- Unraid 7.0 to 7.2 do not read the security token from a header. A request that has the token in a header only fails
  there.
- Do not rename, change or remove an existing custom event, or a CSS selector of the public API: extensions and custom
  CSS depend on them. A new event is fine.
- No fixed theme colours in CSS.
- New text in the interface follows **New UI text in code** under [Contributing
  Translations](README.md#contributing-translations).
- Do not edit `CHANGELOG.md`, or the version, the md5, `pluginURL` and the `<CHANGES>` block in `folder.view3.plg`. A
  release writes them.
- Write the code yourself. Do not copy code from another plugin or project.

## Tests

- A change to what the plugin does comes with a test. A bug fix comes with a test that fails without the fix.
- A test runs the plugin's real code and checks what a user would see: a page's text, a file's content, a log line. It
  does not copy the code under test, and it does not put a stand-in in its place.
- Prove each new test: take your change out, see the test fail, put the change back.
- Tests load the plugin's real source and run it. New test data has made-up names, ids and hosts only.
- The PHP tests are `.github/scripts/*_test.php`. The JavaScript tests are `node` scripts, most of them in
  `.github/scripts`.

## Before you open the pull request

1. Run the checks that need no Docker. They need `xmllint`, PHP and Python:

   ```bash
   xmllint --noout folder.view3.plg
   bash .github/scripts/php_tests.sh
   python3 .github/scripts/check-langs.py src/folder.view3/usr/local/emhttp/plugins/folder.view3/langs
   ```

   The JavaScript tests are listed in `.github/workflows/ci.yml`, in the job `validate`: run the ones for the page you
   changed. Those in `.github/scripts` need `npm ci --ignore-scripts` there first. The Unraid jobs run in Docker: if
   you cannot run them, say so in the pull request.

2. Get a second review of the finished diff. Start a new session, or a second agent, that has not seen your work. Give
   it the diff, this file and `.coderabbit.yaml`. Do not give it your notes or your reasoning. Ask it for real
   failures only: an input or a state, and the wrong result that a user would see.

3. Reproduce each failure it reports, then fix it. If you leave one, say why in the pull request.

4. Read your whole diff once more. Take out debug output, every change that the pull request does not need, and every
   comment over two lines.

5. Fill in the pull request template, and check that the base is `beta` of `chodeus/folder.view3`.

## The pull request

- The title starts with `fix:`, `feat:`, `docs:`, `test:` or `ci:`, then says in plain words what a user gets. A pull
  request of one commit gives that commit the same subject. The release notes start from it.
- The text says what changes and how you tested it, in a few lines.
- The commits and the text describe the change and nothing else: no tool signature, no `Co-authored-by` line for a
  tool, no link to a chat session.
