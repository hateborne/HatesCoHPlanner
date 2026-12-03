# Hate's CoH Planner

A City of Heroes (Homecoming and Thunderspy) character build planner that looks and plays like the in-game
level-up screens: "Choose a New Power", "Choose a Pool Power Set" and "Add an Enhancement Slot",
followed by a build overview with enhancements, IO set bonuses and totals. The build math
(enhancement values, Enhancement Diversification, set bonuses with the rule of 5, totals) is
ported from the game engine's own code and from MidsReborn.

Live site: https://hateborne.github.io/HatesCoHPlanner/

## Features

- Level-up wizard, level 1 to 50, game-strict (Finish unlocks when the level is complete) with Back.
- Pool and epic pool picker, VEAT branches at the level the game offers them, Kheldians.
- Build overview: reopen any level's screen from the level strip, place enhancements, per-power
  totals switches, rule violations flagged in red (never auto-fixed).
- Enhancement picker: Training, origin, invention (with level and boosters), IO sets (attuned
  and superior), Hamidon / Hydra / Titan / D-Sync / Synthetic / Talismans.
- Totals with expandable sources; a totals side tab during the wizard.
- Set Finder (Homecoming builds): pick what matters (defense, recharge, damage, ...) and it ranks
  the enhancement sets the build's existing slots could take, from statistics of community builds.
  A Budget option ranks swaps lower for the rarest salvage their recipes need and leaves out
  PvP, purple and archetype sets and attuned pieces. Each swap shows its net gains and losses; kept
  swaps go into the build or into a copy in a new tab. A shopping list adds up the recipes and
  salvage they need; on the desktop it also writes search lines to paste into the auction house.
- Share links (`.../HatesCoHPlanner/Homecoming/#b=...`: the address names the game server; links
  from before servers, with no server in the address, open on Homecoming), builds saved in the
  browser (only there: the planner has no server, and clearing the browser's site data erases them,
  so saving reminds you to bookmark the build's address), MidsReborn `.mbd` import/export, Mids
  share codes (`|MBD;` and legacy `|MxDz;`), and import of a character saved in game with
  `/build_save` (the `Builds/build.txt` file in the game's account folder).
- Game servers: Homecoming and Thunderspy (`.../HatesCoHPlanner/Thunderspy/`). The server's logo
  shows in the bottom bar (the phone menu on phones); on the New Build screen it opens the server
  list. Switching there clears the archetype and power sets, and, after a warning, the current
  build (builds never move between servers). A visit to the site root with no build open asks which one,
  with the server you last used (at first Homecoming) highlighted: Enter or OK takes it. Coming back
  after 4 hours or more away, the same list greets you with a button that continues your last build.
  Thunderspy has no Mids import or export (MidsReborn has no Thunderspy
  database) and no `/build_save` import (its client doesn't write one); its builds share by link.
- Hero, villain and Praetorian skins by alignment; the game's UI sounds and music (off until
  switched on with the Sound and Music buttons);
  a one-panel-at-a-time layout on phones.

## Data

All game data comes from the live game client files (Homecoming's, and Thunderspy's for its
server), decoded by the Python pipeline in
`pipeline/` with the decoders in `tools/`. MidsReborn's database is a **reference only**, never a
source of truth (the one exception is an approximate older patch, below): it backs up or questions our numbers in the validation report
(`pipeline/report.md`) and maps names for importing and exporting Mids build files. Without it the
pipeline carries the newest existing Mids map forward and skips that report section.

The pipeline's inputs live on your machine and are never committed: copy
`pipeline/paths.example.json` to `pipeline/paths.local.json` (gitignored) and fill in the
Homecoming client folder (`client`), and optionally the folder holding the
`CityOfHeroes_OuroV2_Data` checkout (`source`: loose textures and sounds; without it they come from
the client piggs) and a MidsReborn data folder (`mids`). The `COH_CLIENT`, `COH_SOURCE` and
`COH_MIDS` environment variables override the file. The game fonts are vendored in
`pipeline/inputs/fonts/` (they never change), so they need no input. The run checks its inputs
first and names any missing setting.

`pipeline/patch-watch.json` records the newest Homecoming patch-notes post the data was checked
against (for a scheduled job that notices new patches) and the game version the next run exports
(`homecoming.gameVersion`, e.g. `i28p4`, and `gameLabel`, e.g. `Issue 28, Page 4`). For Thunderspy it
records the release and MD5 of the `tspy/bin.pigg` the data was made from (`binRelease`, `binMd5`).

**Thunderspy.** `python -m pipeline.run --server thunderspy --game-version ts9-6 --game-label
"Release 9.6" --frames-from homecoming/i28p4` reads the Thunderspy client (`servers.thunderspy.client`
in `pipeline/paths.local.json`, or `COH_CLIENT_THUNDERSPY`) and writes `public/data/thunderspy/`, its
own ids (`pipeline/ids-thunderspy.json`) and report (`pipeline/report-thunderspy.md`). Its client has
no enhancement frame data, so it shows Homecoming's frame art. It keeps its own copy of every icon
it shows (`public/assets/thunderspy/`): Homecoming's file where the art is the same, its own where it
differs, so a later Homecoming redraw doesn't change Thunderspy (a newer Thunderspy release's
art does replace older Thunderspy versions' copies, as Homecoming's newest version does).
Thunderspy's download server keeps only the current release's files, so export each release while
it is live: `python -m pipeline.watch` checks the live manifest against `pipeline/patch-watch.json`,
the installed client and the published data, and prints the command to export a new release (exit
status 1 when something needs doing). `python -m pipeline.watch --record` records the release once
it is exported as the default version. `python -m pipeline.compare --server thunderspy` writes
`pipeline/report-thunderspy-diff.md`, every difference of Thunderspy's data from Homecoming's by
internal name, from the committed data alone, to know what to spot-check in the Thunderspy client.

Each game version lives in its own folder, `public/data/<id>/` (`core`, `powersets`, `powers`,
`boosts`, `mids-map`). `public/data/versions.json` lists them (`{"default", "versions": [{id,
label, hash}]}`, where `hash` is `manifest.hash` for cache busting) and `latest.json` names the
default for older clients. Both are written last.

**Older patches from an old client.** A copy of an older Homecoming install adds that patch as
its own version beside the current one: point `COH_CLIENT` at the copy (only the game program,
`bin.pigg`, `bin_powers.pigg` and, for icons, `texture_gui.pigg` / `texture_library.pigg` are read)
and run `python -m pipeline.run --game-version i28p3 --game-label "Issue 28, Page 3 (Dec 16 update)"
--frames-from i28p4` without `--make-default`. For a version that is not the default the report
goes to `pipeline/report-<id>.md` (`report.md` stays the default's) and the asset export only adds
icons `public/assets` lacks, never overwriting the current ones. Clients from before the February 10,
2026 update have no enhancement frame data; `--frames-from` shows that version's frames instead
(cosmetic only, recorded as `framesFrom` in the manifest).

**Approximate older patches.** When a patch's client files are gone, `python -m pipeline.overlay
[--base i28p4]` makes an approximate version of it: the base version's data with each power's
available level taken from the configured MidsReborn database (whose header names the issue and
page), for example `i28p3m`, "Issue 28, Page 3 (approximate)" (since replaced by the real
`i28p3`). It is the one place Mids data
reaches the planner, it is never the default, and `versions.json` marks it with `"approx": true`
and its `"patch"`. Review `pipeline/report-<id>.md`, which lists every changed level. Mids builds
made on that patch then open on it; see `docs/architecture.md`, "Imports and patches".

Refreshing the data after a game patch:

1. `python -m pipeline.run` (add `--force` to ignore the decode cache). Options:
   `--game-version <id> --game-label "<label>"` override patch-watch.json for a new version
   (for example `--game-version i29p1 --game-label "Issue 29, Page 1"`), `--make-default` makes
   it the default in `versions.json` (a new `versions.json` defaults to the first version run),
   `--no-assets`, `--no-validate`.
2. Review `pipeline/report.md`
3. Commit `public/data/`, `public/assets/` and `pipeline/ids.json`

Safety rails: the run aborts before writing anything if any bin decodes with partial records, and
refuses to run if `pipeline/ids.json` is missing or empty while `public/data` holds data
(`pipeline/ids.json` holds the stable IDs that share links use; never delete or renumber it). It
also fails if an asset class ends up smaller than `public/assets/manifest.json` lists. A broken or
missing MidsReborn folder only adds a warning to the report (the newest existing `mids-map.json`
is carried forward, possibly stale). Re-running with no game change produces no file changes.
The decode cache (`pipeline/.cache`) is keyed by the sha1 of the client files and the decoder
source. Git worktrees share the main checkout's cache (`COH_CACHE` names another folder), and one
without its own `pipeline/paths.local.json` reads the main checkout's.

Engine notes: `docs/game-rules.md` (pick, auto-grant and slot rules) and `docs/exemplar-rules.md`
(exemplar rules, pending review).

## Development

Node 20 or newer (CI uses 22).

```bash
npm ci
npm run dev
npm test
npm run build
npm run e2e   # browser tests (Playwright, with the installed Google Chrome)
npm run e2e:built   # the same tests on a production build
```

## License

The code is GPL-3.0 (see `LICENSE`); parts of the build rules are ported from
[MidsReborn](https://github.com/LoadedCamel/MidsReborn), which is also GPL-3.0.

Not affiliated with or endorsed by NCSoft or Homecoming. City of Heroes and all game data and art
are the property of their respective owners.
