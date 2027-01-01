# Contributing to FolderView3

This page says where a change goes and what it needs before it is reviewed.

## Report a bug, or ask for a feature

- **A bug:** open an [issue](https://github.com/chodeus/folder.view3/issues/new/choose) with the bug report form. It
  asks for what is needed: your Unraid version, the plugin's version and the debug log.
- **A feature:** open an issue first, and wait for an answer before you build it. A feature that does not fit the
  project can be turned down however good its code is.

## Send a change

1. Fork this repository. On GitHub's **Create a new fork** page, clear the box **Copy the `main` branch only**: your
   fork then has `beta`. Make your branch from `beta`.

   If your fork has no `beta`, take it from this repository. `my-change` is an example: use your own branch name.

   ```bash
   git fetch https://github.com/chodeus/folder.view3 beta
   git switch -c my-change FETCH_HEAD
   ```

2. Make one change. The rules for code, comments and tests are in [AGENTS.md](AGENTS.md). They are the same for code
   written by hand.
3. Do the steps under **Before you open the pull request** in [AGENTS.md](AGENTS.md).
4. Open the pull request against `beta` of `chodeus/folder.view3`. On GitHub's **Open a pull request** page the
   **base** menu shows `main`: choose `beta`. This repository is a fork itself, so check the **base repository** menu
   too. `main` is the stable channel, and a release moves `beta` into it.

## After you open it

- CI runs the tests on several PHP versions and against several Unraid versions, from 7.0.0 to the newest. Fix a red
  check before you ask for a review.
- The maintainer reviews the pull request, with CodeRabbit's help. CodeRabbit uses the rules in
  [.coderabbit.yaml](.coderabbit.yaml). Fix each finding, or answer it and say why it does not apply.
- To try your change on a server before it is merged, ask in the pull request for a test build. When the maintainer
  adds the `test-build` label, a comment on the pull request gives the URL to install that build from.
- A merged change goes out in the next beta release, and after that in a stable release.

## If you use an AI assistant

You may use one. It must follow [AGENTS.md](AGENTS.md). Many coding agents read that file by themselves; if yours does
not, tell it to read the file before it starts.

You answer for every line of the pull request. Read the whole diff before you open it. A pull request that nobody has
read (long comments, changes that nobody asked for, text that says more than the code does) is sent back before
anything else in it is reviewed.
