# Contributing to Asks

Thanks for wanting to help. Asks is a small project, and pull requests for bug fixes, new
agents and layout work are welcome.

## Before you start

- **A bug fix or a small improvement:** open a pull request directly.
- **A new feature, a new agent or a change to how cards behave:** open an issue first and say
  what you want to change and why. It saves you from building something that does not fit.
- **A security problem:** please do not put the details in a public issue. Open an issue
  that only says you have a security report, and the maintainer will arrange a private way
  to send it.

## Set up

You need Node.js 18 or later, and the Herdr desktop app 0.1.19 or later for anything you want
to see on screen.

```sh
git clone https://github.com/sachin-philip/herdr-agent-ask
cd herdr-agent-ask
npm test
```

The tests need no install step and no Herdr app: they run the mods against stubs in `tests/`.

To try your change in the app, run `node install.mjs` from your checkout. It copies the mods
into `~/.config/herdr-app/mods/` and replaces the Asks mods that are there, so keep a copy of
any local edits you made to the installed files.

## Where things are

| Path | What it is |
|---|---|
| `mods/tabs-asks` | The engine that finds questions (`engine.js`, `parse.js`, `opencode.js`) and the tab bar for each layout (`main.js`, `sheet.js`, `terminals.js`). |
| `mods/asks` | The panel: cards, drafts and sending answers. |
| `mods/spaces-asks`, `mods/sheet-side-asks` | Herdr's spaces lists with a count of waiting asks per space. |
| `layouts/` | The three shipped layouts: `asks`, `asks-terminals`, `asks-classic`. |
| `install.mjs` | The installer, also used to uninstall. |
| `tests/` | Tests, stubs for Herdr's modules, and screen fixtures. |
| `RECIPE.md` | The brief the Herdr gallery reads: how Asks is built, in full. |

## Checks to run

```sh
npm test          # must pass; CI runs this on every pull request
npm run check     # loads each mod in Herdr's checker; needs `herdr-app` on your PATH
```

`npm run check` is not run in CI, because CI has no Herdr app. Please run it yourself when
you touch anything under `mods/`.

`python3 scripts/e2e.py` is an optional live check. It starts temporary agents in your current
space and uses your own signed-in Claude Code and Codex accounts, so it spends your usage.

## What a good pull request has

- **One change.** A fix and an unrelated clean-up are two pull requests.
- **A test.** Parsers and the engine are tested with real screen text: add a fixture under
  `tests/fixtures/` from the agent you saw the problem with, and a test that fails without
  your change.
- **No effect on other agents.** A change for one agent must not alter how cards are read for
  the others. Guard agent-specific code by the agent it is for.
- **A changelog line.** Add it under `## Unreleased` at the top of `CHANGELOG.md` (create the
  heading if it is not there). Say what a user will notice, not how the code changed.
- **Docs that still match.** Update `README.md` when a setting, command or supported agent
  changes, and `RECIPE.md` when the build itself changes.
- **What you tested, and what you could not.** Say which agent versions you tried it with. If
  you could not test something, say so; that is fine and far better than guessing.

## Code notes

- The mods are plain JavaScript modules with no build step and no dependencies. Please keep
  it that way.
- A mod cannot import files from another mod. Shared code is copied: `state.js` and
  `opencode.js` exist in both `mods/asks` and `mods/tabs-asks` and must stay identical.
- `sheet.js`, `terminals.js` and `mods/sheet-side-asks` are copies of mods Herdr ships. Keep
  our changes small and mark each with an `asks:` comment, so the copy can be updated when
  Herdr changes its own.
- Nothing may be answered without the person clicking or pressing a key for it.
- Asks sends an agent's last message to a model only to decide whether it is a question. Do
  not add anything that sends more than that, or sends it anywhere else.

## Adding an agent

The pull requests that added Codex and OpenCode are good models. In short:

1. Check what Herdr reports for the agent (`hc get <terminal> --json`) while it works, waits
   and finishes.
2. Read its questions from the most reliable source it has: a status report or an API first,
   the screen second, a model last.
3. Send answers the way a person would, and check the original question is still open before
   sending.
4. Add fixtures and tests, a row in the README's agent table, and say which version you
   tested.

## Releases

The maintainer cuts releases. Version numbers and release dates in `CHANGELOG.md` and
`README.md` are set then, so leave them out of your pull request.

## Licence

Asks is MIT licensed. By contributing, you agree that your contribution is released under the
same licence.
