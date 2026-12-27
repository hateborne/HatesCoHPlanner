# Architecture and app behaviour

How the planner works, area by area. The rules every change must keep are in `AGENTS.md`; this
file explains the mechanisms behind them. Read the section for the area you are changing.

## Repository layout

```
src/
  main.tsx, App.tsx          entry; CrashGuard wraps the app; stage, toggles, dialogs, footer
  version.ts                 the planner's release version (stamped by the deploy)
  data/
    gamedata.ts              GameData: indexed game data + loadGameData(base, version)
    packed.ts                fetchJson: a data file's download, watched (watch.ts); and brotli
                             copies of the data files for GitHub Pages, switched off
    versions.ts              versions.json, LEGACY_GAME_VERSION, resolveVersion()
    watch.ts                 Watch: when a download last received anything, and a way to give it
                             up (Try again); ask: a file with no answer is asked for again alongside
    servers.ts               game servers: ids, address paths, data folders, logos (SERVERS)
    pets.ts                  the shape check of a version's pseudo-pet file (readPetsFile)
    henchmen.ts              the shape check of a version's real pets file (readHenchmenFile)
    info.ts                  the shape check of a version's power-info extras file (readInfoFile)
    types.ts                 shapes of the exported JSON
    finderstatistics.ts      the set finder's build statistics (public/data/finder/): their shape,
                             checkFinderStatistics, loadFinderStatistics, askFinderStatistics
                             (one download for the page and the finder's state)
    recipes.ts               a version's recipes (public/data/recipes/<version>.json): their shape,
                             checkRecipes, loadRecipes
  engine/                    pure TypeScript build rules (no React, no DOM)
    build.ts                 Build / BuildPick / Slot model, newBuild()
    rules.ts                 BuildRules: availability, picks, auto-granted powers, slots, issues
    requirement.ts           the game's RPN requirement evaluator
    context.ts               the contexts it evaluates with, built from parts (aimedAt: the target, whole)
    effects.ts               plain questions about a power's effects: who it affects (affectedBy),
                             whether a mod lands on its caster (affectsSelf), every mod (eachAttribMod)
    combat.ts                in combat or out of it: each version's power events, a fight's events,
                             the suppressions it starts (combatHooks; the Out of Combat switch)
    schedule.ts              pick / slot / pool / epic level schedules
    levelup.ts               where leveling or a respec goes on from a build alone (continueTarget,
                             respecUnfinished), and a step's slot levels (spreadSlots)
    enhance.ts               enhancement values, ED, origin and set validity, set rarity, help text
    boostsetbonus.ts, totals.ts  set bonuses (rule of 5) and the totals panel
    powerinfo.ts             detailed power numbers (base vs enhanced): powerInfo, which runs the parts
    powerinfo/               its parts, one job each (the client's uiPowerInfo.c)
      types.ts               the result types (Seg, InfoRow, InfoEffect, PowerNumbers, PowerInfo, RunAs)
      markup.ts              the client's markup (parseMarkup), number and duration formats, strings
      tagmodes.ts            an effect group's tag mode (tagMode)
      attribs.ts             attribute offsets and aspects; power, target and attribute names
      templates.ts           templates (one mod on one attribute) and their helpers: ticks,
                             markAllTypes, requirementNotes, attribValueMarkup
      run.ts                 InfoRun: what one call works out first and every part reads (makeInfoRun)
      damage.ts              the template walk and the damage totals, with pets and executed powers
      figures.ts             the figures and the numbers behind them (powerFigures)
      rows.ts                a row, and a value with and without its enhancements
      targetinfo.ts          the target table (targetRows)
      effectlines.ts         the effect sentences, the pseudo-pets' first (effectLines, petLines)
    boost.ts                 the build's damage boosts, for the damage a power info shows
    placing.ts               where the enhancement picker's Place puts the pieces chosen
    petcards.ts              the totals' Pets and Minions rows and cards (petEntries, makesPets)
    pettotals.ts             a pet's totals for its pane: what lands on it (petTotals, petPowerOn)
    finder/                  the set finder's engine (see "Set finder (engine)" below)
      query.ts               a search: goals and importance, set tags, wanted bonus and depth
      goals.ts               what each stat and power channel is worth to a search (weightsFor)
      roles.ts               what a power is for: attack, self heal, control, other (rolesOf)
      core.ts                FinderBase: the build read once, and the quick totals change of a re-slot
      score.ts               Scorer: a re-slot's worth, gutted powers, needs
      candidates.ts          which sets and pieces may be offered; piece kinds; wanted-bonus options
      setcosts.ts            how dear each set is, for the cost tie-break (SET_COST, RARITY_COST)
      search.ts              searchSwaps / findSwaps: the ranked swaps, legal ones only
      warnings.ts            what a swap costs that the player should see
      pending.ts             kept swaps and the build they make (applySwaps: one copy of the
                             build for all of them; keepSwap)
      diff.ts                buildDiff: exact gains and losses from two full totals
      dealt.ts               the damage types a build's own powers deal (damageTypesDealt)
      procs.ts               a damage proc's chance, rate and damage a minute (procChance, procFigures)
      powernumbers.ts        a power's own numbers with a slotting (slottedNumbers)
      bonusvector.ts, eligible.ts  bonus lines kept per search; the sets each power takes
      labels.ts, view.ts     words (stat names, amounts, warnings) and lists for the screens (the
                             bonuses to ask for, set types, results grouped by set)
      shopping.ts            the shopping list: recipes, salvage and enhancements to get, and the
                             auction house search lines (shoppingList, auctionLines)
    actions.ts               pure edits (setPick, addSlot, setEnh, ...), swapPick and raiseToCap
    validate.ts              checkBuild(): check and repair builds from outside the app
    migrate.ts               fitToPatch(): swaps that fit an import moved to another patch
  io/
    share.ts                 #b= share links (bit-packed, deflated, base64url)
    mids.ts                  Mids .mbd and share codes (|MBD; and legacy |MxDz;): the entry, with
                             every name other code imports
      mids/                  its parts: types, map (the Mids map's loading), names, translator,
                             comment (the link kept in an export), importmbd, exportmbd, chunks
                             (the share codes), checks, text (pasted text and files)
    midspatches.ts           which patch a Mids build was made on (Mids database version table)
    buildtxt.ts              Homecoming's /build_save file (build.txt) import
    importproblem.ts         import failures in plain words (ImportProblem), file reading
    library.ts               builds saved in the browser (IndexedDB)
    binary.ts                byte reader / writer helpers, size-capped decompression
    limits.ts                IMPORT_LIMITS: every limit an import keeps to, by format
    filename.ts              safe names for downloaded files
    shopping.ts              the set finder's shopping list as the browser keeps it (localStorage)
    storage.ts               tryStorage: a use of localStorage or sessionStorage that survives it
                             being blocked or unreadable
  state/store.ts             zustand store: data, current build, level-up flow, dialogs; the load
                             flow and everything that runs when the page starts
    store/                   its parts that need no store: types, switches (the browser
                             settings), remembered (the build the browser keeps), downloads (the
                             version lists and game data, once per page), buildserver (the server
                             a build or share code opens on), levelflow (the level-up flow's steps)
  state/finder.ts            the set finder's store: statistics, search, results, kept swaps,
                             the shopping list
  state/finderopen.ts        whether its pane is open (apart, so the engine loads on demand)
  state/combat.ts            the totals' Out of Combat switch (in memory only: off on every visit)
  state/lastserver.ts        the server last shown in this browser (the server list starts on it)
  state/lastused.ts          when this browser last used the planner (the 4-hour return)
  state/tabtitle.ts          the browser tab's title, which follows the build's name
  ui/
    screens/                 Setup (New Build), ChooseNewPower, ChoosePoolSet,
                             AddEnhancementSlot, Overview, EnhancementPicker, BuildMenu,
                             SetFinder (the set finder's pane, loaded on demand),
                             FinderShopping (its shopping list) and FinderPicking (the overview's
                             totals box while its powers are picked)
      overview/              the overview's parts: geometry.ts (its columns, rows and sizes),
                             PickGuard, LevelLog, LevelOrb, OverviewTooltips
      setfinder/             the set finder's parts: SearchForm, SearchButton, ResultList,
                             Detail, Diff (gains and losses), SwapLine, Shopping (the shopping
                             list's host), ChoosePowers, Note
    components/              game chrome (frames, bars, rings, scrollbars, text, tooltips);
                             FinderIcon (the set finder's button icon and name);
                             PetCard (the Pets and Minions rows, the pet pane, usePetCards);
                             Backdrop (the full-stage layer behind a pop-up)
      chrome/                what Chrome.tsx exports, by job: TitleBar, Frames, NextButton,
                             Buttons (MenuBar, InfoButton), Texts, Counters, SlotRing
    skin/                    metrics.ts (virtual-screen maths), skin.ts (hero/villain/praetorian),
                             palette.ts (the planner's own colours that several screens share)
    hover.ts                 hover / tooltip state (kept out of the screens on purpose)
    format.ts                percentText: a value as a percent with two decimals
    powersetgroup.ts         PowerSetGroup: one power set's entries under one heading in a panel
    floating.ts              where hover tooltips go (pure placement maths)
    press.ts                 press-and-hold on touch screens, Enter / Space / Delete for keyboards
    stagelayout.ts           which layout a window gets and its stage size (pure)
    escape.ts                Escape-key stack (useEscape)
    sound.ts                 game UI sounds and menu music (both off until switched on; see below)
api/                         the Planner API (see "Planner API" below)
  datafolder.ts              DataFolder: a site's game data read from disk, checked like the site
                             checks it, the versions in use kept
  openbuild.ts               openShareCode: a share code opened as the site opens its link
  problems.ts                what is wrong with a request, in words for a field (not an address)
tests/                       vitest; tests/helpers/data.ts loads public/data through DataFolder
  fixtures/builds/           forum builds (Mids data chunks, .mbd files) the browser tests recreate
  fixtures/golden/           the golden numbers: recorded builds and the engine's figures for them,
                             per server and game version (see "Golden numbers" below)
  fixtures/corpus/           the recorded corpus: the links, stored builds and Mids exports each
                             release wrote (see "Recorded corpus" below)
  corpus/                    what records it: record.mjs and recordrelease.ts
e2e/                         Playwright browser tests (playwright.config.ts; a pull request check
                             too; playwright.built.config.ts runs them on a production build);
                             screens/ for the screenshot check (local only)
research/                    the build research (npm run research; owner's machine only): reads a
                             folder of community builds and writes the set finder's statistics
  builds.research.ts         the run: import every build, measure, aggregate, write
  corpus.ts                  reading the folder: .mbd files, share codes in text files and pages
  measure.ts                 one build's facts; what the game's set bonuses offer an archetype
  aggregate.ts               stat values, needs, set and piece usage
  report.ts                  pipeline/report-finder.md
public/data/<version>/       exported game data per game version (generated, committed)
public/data/finder/          the set finder's build statistics, stats.json (generated by the build
                             research, committed; no link reads it)
public/data/versions.json    version index {default, versions: [{id, label, hash, patch?, approx?}]}
public/data/latest.json      {dataVersion}: the default version, for older clients (written last)
public/data/thunderspy/      Thunderspy's data: its own versions.json and version folders (no mids-map)
public/data/pets/<version>.json  each version's pseudo-pets, beside the version folders (generated;
                             Thunderspy's in public/data/thunderspy/pets/)
public/data/info/<version>.json  each version's power-info extras, beside them (generated;
                             Thunderspy's in public/data/thunderspy/info/)
public/data/henchmen/<version>.json  each version's real pets, beside them (generated;
                             Thunderspy's in public/data/thunderspy/henchmen/; the totals' Pets
                             and Minions section and the pet pane read it)
public/data/recipes/<version>.json  each version's dropped recipes and their salvage, beside the
                             version folders (generated; the set finder's shopping list and
                             its budget searches read it)
public/assets/               icons, UI textures, fonts, sounds (generated, committed)
public/assets/thunderspy/    Thunderspy's copy of every icon it shows (generated)
public/servers/              game server logos (placed by hand, WebP; not pipeline output)
public/favicon.png           the site icon (placed by hand)
pipeline/                    Python data pipeline (runs on the owner's machine only)
  run.py                     entry point: python -m pipeline.run
  overlay.py                 approximate older-patch versions (python -m pipeline.overlay)
  pets.py                    a published version's pseudo-pet file only (python -m pipeline.pets)
  pets_test.py               the pseudo-pet export's tests (python -m unittest pipeline.pets_test; run by CI)
  henchmen.py                a published version's real pets file only (python -m pipeline.henchmen)
  henchmen_test.py           its export's tests (python -m unittest pipeline.henchmen_test; run by CI)
  info.py                    a published version's power-info extras file only (python -m pipeline.info)
  info_test.py               its export's tests (python -m unittest pipeline.info_test; run by CI)
  watch.py                   a new release on a server's live manifest (python -m pipeline.watch)
  watch_test.py              its tests (python -m unittest pipeline.watch_test; run by CI)
  compare.py                 what another server's data does differently from Homecoming's
                             (python -m pipeline.compare --server thunderspy)
  compare_test.py            its tests (python -m unittest pipeline.compare_test; run by CI)
  recipes.py                 a published version's recipes and salvage (python -m pipeline.recipes;
                             its test, recipes_test.py, is run by CI)
  pvp.py                     which effect groups only apply in PvP (its test, pvp_test.py, is run by CI)
  export.py                  the decoded client -> the JSON the site loads
  patch-history.json         the patch timeline (docs/patch-history.md; patch_history_test.py,
                             run by CI, checks it)
  config.py                  inputs, preflight checks, atomic writes
  ids.json                   stable IDs (append-only)
  ids-thunderspy.json        Thunderspy's stable IDs (append-only)
  check_ids.py               every ids file well formed and only appended to (run by CI)
  forced_respec.py           a class's forced level-up respec where the planner looks for it
                             (its test, forced_respec_test.py, is run by CI)
  patch-watch.json           per server: newest patch seen (Thunderspy: release and MD5 of its
                             tspy/bin.pigg); game version id and label
  inputs/fonts/              vendored game fonts (never change)
  report.md                  validation report of the last run
  report-<id>.md             report of a version that is not the default (pipeline.run), or what an
                             approximate version changed (overlay.py)
  report-thunderspy.md       Thunderspy's report (report-thunderspy-<id>.md for older versions)
  report-thunderspy-diff.md  every difference of Thunderspy's data from Homecoming's, by internal
                             name (pipeline.compare; to spot-check in game)
  report-finder.md           the build research's report: what was read, how the Mids import held
                             up, and the statistics in tables (npm run research)
tools/                       standard-library Python decoders for client file formats
scripts/release-version.mjs  the version a deploy publishes (plain Node; run by pages.yml)
scripts/precompress.mjs      pre-compressed copies of a built site's text files (run by pages.yml
                             on the build for the site's own domain)
scripts/deploy-report.mjs    what a deploy did for each target, GitHub Pages and the domain (run by
                             pages.yml's last job)
scripts/release-notes.mjs    a release's notes: the changelog's lines new since the last (pages.yml)
scripts/changelog-stamp.mjs  moves a release's lines under its version's heading on main (pages.yml's
                             stamp-changelog job)
scripts/audit-dev.mjs        the CI dependency audit's check of the build and test tools
hosting/                     the site's own domain (docs/hosting.md): Caddyfile, planner-update.sh
                             and its systemd service and timer
docs/game-rules.md           pick, auto-grant and slot rules ported from the engine source
docs/exemplar-rules.md       exemplar rules (pending the owner's review)
docs/releases.md             versions, the deploy's stages, the changelog, main's rules
docs/hosting.md              the site on its own domain and its host
docs/pipeline.md             the data pipeline
docs/patch-history.md        the patch timeline, to tell which patch an old client is
.github/workflows/           ci.yml (pull request checks, always main's copy), pages.yml (started
                             by hand: picks and tags a version, stamps the changelog on main,
                             deploys GitHub Pages, and builds, signs and attaches the domain's
                             site file)
```

## Servers and versions

- Game servers (`SERVERS` in `src/data/servers.ts`) keep their `id` (stored in builds) and `path`
  (the address segment, `/HatesCoHPlanner/Homecoming/`) forever. A build, saved build or link that
  names no server is Homecoming's, and Homecoming's data stays in `public/data/`; another server gets
  its own data folder (`public/data/<server>/`, with its own `versions.json`). The share code carries
  no server: the link's address does. An address that names a server the site doesn't carry is
  refused, never opened as Homecoming. Anything that makes a build from a server's data (imports,
  `checkBuild`, `newBuild`) stamps that server on it.
- Every game version id names its server by its prefix: `versionPrefix` in `SERVERS` and
  `version_prefix` in `pipeline/config.py`, kept in step (Thunderspy's start with `ts`, release 9.6
  is `ts9-6`; Homecoming has none, and its ids are those no other prefix starts). The pipeline
  refuses an id with the wrong prefix, or one another server's `versions.json` lists. A share code
  names its version, so `shareServer` (`src/state/store/buildserver.ts`, through `versionServer`)
  opens a bare code on the server its version belongs to and refuses a code whose version is
  another server's
  than the address names (`wrongServer`): a Thunderspy code is never read with Homecoming's ids.
  It downloads nothing to decide, so a link never fails because another server's files won't load.
  A new server gets a prefix no other starts with or is started by (`tests/shareserver.test.ts`).

## How it works

**Loading.** The app fetches its game server's `versions.json` (Homecoming's is
`public/data/versions.json`), then loads the game version the current build asks for (the default
for a new build), with `?v=<hash>` against stale caches. The New Build screen's version picker
switches versions; each version is fetched once per page. The version's pseudo-pet file is fetched
once those files have arrived and is never waited for (`loadGameData`): it is attached when it
arrives (`GameData.setPets`, which takes it only when every part is well formed,
`src/data/pets.ts`), an open power info panel then shows its pets (`subscribePets`), and a missing,
damaged or slow one only leaves pet damage out. The version's power-info extras file is fetched the
same way (`GameData.setInfo`, `src/data/info.ts`, `subscribeInfo`; a file naming another version is
refused); without it the power info shows no effect notes and keeps the planner's own wording. The
version's real pets file is fetched only once a build has a power that may make a real pet
(`makesPets`: more EntCreate mods than the pets file lists pseudo-pets for it, decided once the pets
file's fetch has ended, `GameData.petsSettled`; `GameData.requestHenchmen`, called by the totals'
hosts through `usePetCards`; once per version),
taken through `GameData.setHenchmen` (`src/data/henchmen.ts`) and heard through
`subscribeHenchmen`; a fetch the network fails is asked for again on the build's next change (a
missing file is not), and without the file the totals show no Pets and Minions section.

**Brotli copies on GitHub Pages (switched off).** GitHub Pages sends a file gzip-compressed and
nothing smaller. The planner can get around that: a build marked `HCP_BROTLI=1` asks for a brotli
copy of each of a version's four files (`name.json.br`, about a third of what gzip makes of it,
made by `node scripts/precompress.mjs dist/data br`) and unpacks it in the page, in a browser whose
`DecompressionStream` takes brotli (`fetchJson` and `viaCopy` in `src/data/packed.ts`); any other
browser, and any copy that is missing, stalls (`COPY_STALL_MS`) or won't unpack or parse, gets the
file itself. The deploy does not use it (the owner's decision, November 20, 2026), because it trades
certainty for size:

- It reaches few visitors. Every browser unpacks brotli that a web server sends (as the site's own
  domain does, `docs/hosting.md`), but only Firefox 147+ and Safari 18.4+ unpack it in a page;
  Chrome does not.
- The visitor's browser decides, not a release: the day Chrome's `DecompressionStream` takes
  brotli, most visitors would move to the copies with no deploy and no test.
- It was never seen on GitHub Pages itself (how the host serves a `.br` file can't be tried before
  a deploy), nor in Safari.
- A copy that stalls is only given up for the file after `COPY_STALL_MS` (30 seconds), longer than
  a visitor waits.

Before switching it on again, settle those: a short stall limit, a browser list the site chooses,
and a trial on the real host. The code and its tests (`tests/packed.test.ts`) are kept for that.

**Servers and the address.** The page address names the game server:
`/HatesCoHPlanner/<path>/#b=<share code>` (`serverFromPath`, any case). The build step copies
`index.html` to `<path>/index.html` for each server (`serverPages` in `vite.config.ts`) so GitHub
Pages serves those addresses. It also writes `404.html` (`notFoundPage`): a server address in
another case or with more after it (`/HatesCoHPlanner/homecoming/x`) goes on to that server's page
with its `#b=` code (`notFoundRedirect`, written into the page and allowed by its hash in the page's
CSP); anything else gets a "not found" page linking to the planner, so an unknown server's link is
never opened as Homecoming. The site base is GitHub Pages' `/HatesCoHPlanner/` (`PAGES_BASE`)
unless the build is told another (`HCP_BASE`, `siteBase` in `vite.config.ts`): the deploy's second
build, for the site's own domain, has `/`, so its addresses are `/<path>/#b=<share code>`. There a
link made on GitHub Pages still opens: its 404 page sends `/HatesCoHPlanner/<path>/` on to
`/<path>/`, and a pasted one is read the same (`onThisSite`); on GitHub Pages both do exactly
what they did (`docs/hosting.md`). On load, a share link opens on the server its address names (none:
Homecoming; one the site doesn't carry: refused, `NamedServer.unknown`); a remembered build opens
unless the address names another server. After a long break (`RETURN_AFTER`, 4 hours without a
click, tap, key or wheel in any tab: `hcp.lastUsed`, `src/state/lastused.ts`; only a recorded time
counts, so none on record, a damaged one or blocked storage opens the build as before) the player's
own build doesn't reopen unannounced: the remembered build, or a link holding
its share code (a reloaded tab's address), opens the server list with a Continue button for it
(`askServer`'s `resume`, answered `CONTINUE_BUILD`), highlighted so Enter takes it, and its data
loads while the list is open. A tile starts New Build on its server instead; the build stays
remembered until something replaces it, and whatever would while it isn't open (New Build's Finish,
an import, a saved build, a link pasted into the address bar) asks first: go ahead, "Open it", or
Cancel, which Escape and Enter take (`askOverRemembered`, `askThreeWay`). A link someone else sent
opens at once; one pasted into the address bar while the load's server list is open starts the load
over with it, and one pasted while the load is still downloading is read when that load is done, as
a link pasted into an open planner (`readPastedLink`). With no build, New Build opens on the server the address names; failing that, a link
refused for what it holds (damaged, a build `checkBuild` refuses) opens New Build on its own server
(the default for a damaged code, as every link at the site root did before servers) and says why;
failing that, once `SERVERS` holds more than one, a visit asks in the server list dialog
(`askServer`). The server this browser last showed
(`hcp.server`, `src/state/lastserver.ts`), else the default, starts highlighted, so Enter, Space or OK
takes it, and its data starts loading while the list is open; hovering a tile doesn't move the
highlight. Otherwise New Build opens on the only server. The address is then rewritten in place to the build's
server (with no build, the server shown). The server logo (`ServerLogo`, in the desktop bottom bar
and at the top of the phone menu) shows on every screen, but only New Build makes it the selector: it
opens the same list there, and picking another server shows that server's data and clears the
archetype and both power sets (another server's ids mean other archetypes and sets); the origin
carries over by its internal name (`carryOrigin`). A build is never
moved to another server: a switch with a build in the background asks first (`askConfirm`; a build
with no work in it, `hasWork`, is cleared without asking), then clears that build (this tab's storage
and its share code in the address), and `selectServer` is refused outside New Build; the list closes
if a build opens behind it or a dialog opens over it. New Build only starts a build on the data its choices were made on
(`startBuild` refuses ids the shown data lacks). Import reads a pasted link's server
from its address (`serverInLink`); a bare code opens on the server its game version belongs to
(Homecoming's for a code from before servers). A share code left in the address by a link that
couldn't open is dropped once the address moves to another server, and the error screen leaves the
address as it was, so Try again and a reload read the same link.

When a download fails or stalls: a link whose server's version list won't load stops on the error
screen (one fixed sentence, `LOAD_FAILED`; the details go to the console), and so does a build the
player just asked to continue. Any other remembered build whose server's version list or data won't
load is passed over, and so is one `checkBuild` can't read at all (said in a dialog): the next
candidate, then New Build or the server list, so one server's files being down never keeps the
player from the others, and a stored build can't hold every later load on the error screen. Nothing
is removed from storage.

A download that stalls is told from one that is slow by what it receives. The downloads behind
each thing the load waits for are watched together (`Watch` in `src/data/watch.ts`): a version
list, or a version's four files as one, since a slow connection may deliver them one after another
and a file waiting its turn looks just like one that stalled. Nothing begun or received for 5
seconds (`STALLED_MS`) counts as stalled; a download still receiving, however little, never does.
Two rules keep a slow connection from being punished for being slow:

- **Nothing is cancelled by itself.** While a file has no answer and its watch has stalled, the
  file is asked for a second time alongside the first, past the browser's cache, at most twice
  more and 5 seconds apart (`ask`, `EXTRA_ASKS`). An extra ask is no sign of life for the watch,
  so every file with no answer is asked for again at the same pace, and Try again can still tell
  that nothing is coming. Whichever ask answers first is used and the others are let go of,
  so a request that is only slow to answer loses nothing, not even its place in line. Once the
  answer has come the download is its body, which is never asked for again by itself: a body that
  stalls part way is left as it is, so a connection that only paused picks it up where it was.
- **A download that is receiving is never given up**, not even by the player. Try again is offered
  on the loading screen after 10 seconds with no question on screen (`LoadingScreen` in
  `src/App.tsx`); `retryLoad` gives up the downloads that have stalled, keeps those still coming
  in (the new load waits for them too), fetches everything else afresh and starts the load again.
  New Build has no Try again: there, picking the server or version again does the same for its
  download (`kept` in `src/state/store/downloads.ts`, asked with `retry`). When one of a version's
  four files fails, the load has failed, and the other three are given up with it
  (`loadGameData`).

Giving a download up (`Watch.cancel`) cancels its requests and marks the files still under way, so
that each is next asked for past the browser's cache (`asAgain`, `cache: 'reload'`). Both matter:
when a download of an address is under way, a browser gives a new request for that address the
same download (seen in Chrome), so a stalled file could otherwise only be fetched again by
reloading the page. A browser
that can't hand a body over in parts (no `TransformStream`) can't tell the watch what arrives;
while such a body is being read its watch is never called stalled (`Watch.unheard`), since it may
be arriving all along.

A page whose script
never arrives has no loading screen at all (right after a release a browser may still hold the page
from before it, naming a script file that is gone): `index.html` itself then says to reload, in a
note of plain HTML and CSS that shows once `#root` has stayed empty for 10 seconds
(`#not-started`; `tests/notstarted.test.ts`). Only the newest `load()` shows what it loaded
(`loadSeq`), and of two quick picks of a version or server on New Build the last one wins
(`serverSeq`). `tests/loadfallbacks.test.ts` covers these.

What a server offers is in its `SERVERS` entry: `midsDb` (MidsReborn's name for its database; none
for Thunderspy) and `buildSave` (its client writes `/build_save` files; Thunderspy's doesn't). Without
them the build menu hides the Mids exports and the file button, and an import of Mids text or a
`build.txt` is refused in words (`midsUnavailable`, `noBuildSave`) that name the server it belongs to;
other text is refused naming only what that server reads (`notReadableOn`, `readableOn`).
Thunderspy keeps the engine's rules (ported from Homecoming's client and the game source) wherever its
data doesn't decide them; its staff-only sets (Organic Armor) stay off New Build because no player
passes their powers' BuyRequires (`startingSets`).

**Imports and patches.** A Mids build records only its Mids database version, so
`midsMadeOn()` (`src/io/midspatches.ts`) looks it up in the owner-confirmed table. An unlisted
version is placed by number: between two listed versions it belongs to the nearest one below it,
one older than every listed version was made before the oldest listed patch, and one newer than
every listed version is unknown and opens on the default version (it may be any later patch, so
today's Mids builds never land on older data). The planner's own exports
name their game version (`BuiltWith.GameVersion`, which Mids ignores). Old `|MxDz;` codes record
nothing and open on the default version; their layout follows the save version they carry (a
power's ProcInclude from 3.10, the inherent-slot fields only from 3.20: `mxdzToMbd`). A code
posted from the original game's Mids (1.9x) may hold a power index today's map lacks; when the
"Hero Plan" text above it is pasted too, `parseHeroPlan` reads its `Level N: name` lines (within
`IMPORT_LIMITS.mids.plan`, hidden characters stripped) and `planNames` names such a power from the
line at its level, by display name, else by the last part of its internal name (Afterburner), only
when exactly one pickable power of the build's sets matches; a name is never shown. `importTarget()` (`src/data/versions.ts`) then opens the
build on its own patch when the site carries it, exact data before approximate. Otherwise it
offers the nearest newer patch, or the newest. A move first lists the swaps `fitToPatch()` makes
in the confirm dialog: picks trade places, slots trade the levels they were gained at, nothing is
removed. The overview then keeps that list ("Changes for ...", `PatchNotes`) until it is
dismissed.

A `/build_save` file (`build.txt`, `src/io/buildtxt.ts`) is the live client's dump of a
character, written with internal names, and opens on the default version. It holds no alignment
and no slot levels: the game never stores the level a slot was added at, nor whether the build
came from a respec. So the import asks for the alignment and the build type in the dialog
(`askChoices`). Leveling is offered only when `leveledSlotShortfall()` finds that the slots could
have come from leveling, and never for an archetype planned as Respec only (`respecOnlyNote`). Either way each added slot takes the lowest free slot level at or after
its power's level (`lowestFreeLevels()`, the respec screen's rule).

MidsReborn names 9 epic pools its own way (`Epic.Ice_Mastery_DefCorr` is the game's
`Epic.Defender_Ice_Mastery`), and its CrypticPowerNames.mhd doesn't list them, so
`MIDS_EPIC_POOLS` (`src/io/mids/names.ts`) maps them both ways; `tests/importproblems.test.ts` checks
every target exists and that the archetypes each name is for can take it.

**Names between Mids and the game.** Mids names some powers its own way, and Homecoming has moved
names around inside a set (its Stalker Shield Defense power named Deflection is the one players see
as Battle Agility). `mids-map.json` matches each Mids power by the name players see within its set,
else by its own name (`pipeline/mids_map.py`, `match_powers`): `names` reads a Mids name ("" for a
Mids power the game lacks), `exportNames` gives the Mids name an export writes ("" where Mids has
none), and `powers` gives the legacy `|MxDz;` indexes, each power's export name first. `renames`
stays the CrypticPowerNames table it always was.

**The planner's own exports.** Mids export is best effort, and the menu says so with every
export. The `.mbd` and `|MBD;` exports put the build's share link in the build comment, which Mids
shows and keeps when it saves the file, and the game version alone on the comment's last line
(`i28p4`), which `midsMadeOn` reads to open a file Mids saved again (Mids writes its own
`BuiltWith`) on the version it was made on. On import (`importParsed`), `linkedBuild` decodes the
first link after the planner's label that is for the file's game version and passes `checkBuild`
(a link a player pasted in is not read), and `importMbd` compares the file with what the planner
would export for that build, matching picks by their Mids name and level, so an entry Mids leaves
out moves nothing. Every power entry and slot the file still holds as exported comes back exactly
from the link: attuned pieces, base slot levels, powers without slots of their own and the
powers' on/off switches (MidsReborn 3.8 turns every StatInclude on when it saves, and writes an
SO's unused IoLevel as 1, so neither counts as a change). The comment's lines end in CR LF, which
Mids' comment box shows as line breaks. Picks Mids
has no record of come back where their place is still free. The respec and level settings come
from the link only while every pick is the link's. Whatever was changed in Mids is read from the
file. A link is never followed. A file whose link is missing, damaged, for another game version or
for other power sets is read from its Mids fields alone. Exports made before the link
(they name the planner in `BuiltWith.App` and have no link) wrote the game's power names, and are
read through `renames` alone, as they always were. A `|MxDz;` code has no comment and is read as
Mids means it.

**Pieces and powers Mids lacks.** Mids has no attuned version of ordinary sets, no superior
purples, Synthetic Hamidon enhancements or Yin's talismans: the export writes the nearest piece (the
crafted piece at the top of the set's range, the Hamidon enhancement, the Single Origin piece of the
type) and one warning per set or kind; a piece with nothing near it (the pre-order pieces) leaves
the Mids slot empty. Two-origin pieces go as DOs, and a Mids DO comes back as the first two-origin
piece of its type the build's origin can use. A power or power set Mids has no record of is named
in a warning. Set pieces Mids keeps under another internal name (its Shrapnel is the game's
Artillery) are matched by their full name both ways (`Translator.boostByLongName`).
`tests/midsmap.test.ts` sends every power and enhancement a player can pick through the map and
lists what Mids lacks; `pipeline/report-mids-<version>.md` says where Mids reads otherwise.

**Text from outside** (a link's build name or game version, a file's names) is never repeated as
it came: build names go through `cleanName` (plain text, at most 40 characters), names from imported
files and a pasted link's unknown server name (`unknownServer`) through `readable`, and a missing game
version is named as its patch or not at all (`missingVersionNote`). A crafted link must not make the planner's own notices say what it likes.
Every navigation goes to a fixed address written in the planner's code: on this site, or an outside
page opened in a new tab (the Support dialog's charities, the wiki page a dialog's `link` opens).
None takes its target from a link, a build or a file.

**Import failures** are told to the user in the dialog (`tell`), never as raw error text
(`src/io/importproblem.ts`). Something wrong with what they gave the planner (a code cut short, a
damaged file, a build for another server) is thrown as an `ImportProblem`: what is wrong and what
they can do about it, in plain words. Anything else (game data that won't load, a bug) gets one
calm generic message, with the details in the browser console. What an import couldn't bring over
(a power or enhancement the data lacks) is listed after the build opens ("Imported, with gaps").
New import code throws `ImportProblem` for every failure the user can fix.

**Import limits.** Everything imported comes from strangers, so no input may make the tab do
unbounded work. Every limit is in one table, by format (`IMPORT_LIMITS` in `src/io/limits.ts`).
Decompression stops at a ceiling (`inflated` for share links and `|MxDz;` codes, the 2 MB
build-file size, `text`, for `|MBD;` Brotli data), counts past any real
build's are refused (picks, slots, granted powers, Mids power entries and sets; a `/build_save`
file's powers, slots and the lines its reader can't place), pasted text and files over 2 MB are
refused, and a `.mbd` whose fields have the wrong types is reported as damaged (`isMbd`). Downloaded file names are cleaned (`src/io/filename.ts`). `tests/importlimits.test.ts`
covers these; new import code keeps to them. The published page also carries a
Content-Security-Policy (`vite.config.ts`, built pages only): everything is loaded from the site
itself, so a new outside resource needs the policy changed with it.

**Sound and music.** Both switches start off and stay off until switched on (`startsMuted` in
`src/state/store/switches.ts`; Music reads as any switch does), so a first visit downloads no sound
at all: the menu music is the largest file the site has (2 to 5 MB a track) and used to start on
the first click. While
Sound is on, the 59 interface sounds (1.5 MB together) are fetched ahead of their first play, a few
at a time, so none lags (`loadSounds` in `src/ui/sound.ts`): at once when Sound is switched on, and
once the page is up for a visitor who left it on. Switched off part way, no further download
starts (the few under way finish), and the rest are taken up when it is on again; a sound heard
before its turn is not fetched a second time. They are kept as object URLs and played from
memory (hence `blob:` in the policy's `media-src`). The list of their names is read from
`public/assets/sounds/` at build time (`__HCP_UI_SOUNDS__` in `vite.config.ts`), so it can't fall
out of step with the files; a browser that can't play Ogg Vorbis fetches none. The music has
a track for each alignment's skin, and each is fetched when it first plays (so up to three, as the
alignment on screen changes). `tests/sound.test.ts` covers
these.

**Engine.** `BuildRules` (`src/engine/rules.ts`) answers every question the screens ask: what can
be picked at a level, what is auto-granted, where slots can go, what is wrong with the build.
`totals.ts` and `enhance.ts` do the math with the game's own tables: enhancement curves,
Enhancement Diversification, boosters and exemplar handicaps, set bonuses with the rule of 5,
and archetype caps. The power info (`powerinfo.ts`) adds the damage of the pseudo-pets a power
makes and of the powers it executes, and lists the pets' effects, as the live clients do
(`docs/game-rules.md`, "Pseudo-pet damage"). It lists Fiery Embrace's and Dual Pistols' ammo
groups and Homecoming's Stalker team crits with the client's notes and chances
(`docs/game-rules.md`, "Tag modes"). Given a build's damage boosts (`damageBoost`, `boost.ts`: what
the totals count, clicks switched on included), its damage rows and damage lines read the boosted damage, and it counts
Fiery Embrace's groups while it is switched on (`docs/game-rules.md`, "Boosted damage"); every
Advanced tooltip passes them (`AdvancedInfo`'s `rules`).
`petcards.ts` makes the totals' Pets and Minions rows (`petEntries`): each kind of real pet the
build's powers make at the totals' level and how many, with its card worked out only when first
shown (`PetEntry.card`): its stats and its attacks and other powers through the power info, run as
the pet (`powerInfo`'s `runAs`), with the build's upgrades applied (`docs/game-rules.md`, "Real
pets"). Pets of one name, class and powers other than attacks share a row (Gang War's posse).
`pettotals.ts` works a pet's stats out as the totals work a character's (`attribLines`, `lineBook`
and `finishTotals` in `totals.ts`, against the pet class's base values and caps): its own powers,
the other pets' and the creator's that reach it, and the build's pet aura IOs, each source named
with its owner ("Maneuvers (yours)", "Maneuvers (Enforcers x2)"). A pet power counts when its
switch says so (`petPowerOn`: `Build.petOn`, else `petPowerDefault`: autos, toggles and a click
buff that lasts at least its recharge on).
The totals list the pets (`PetRow`, `src/ui/components/PetCard.tsx`); a click opens the pet pane
(`usePetPanel`, `PetPanelLayer`, drawn by the overview and the side totals; on the desktop it pops out
of the row, to its left, `placePopOut`): the stats in the totals' own panel (`TotalsPanel` with
`nonZero`, only the rows that aren't zero, and a Powers section first, under a line per making
power: "Battle Drones: x3 (Level 19)"), and a switch on each power that can move a stat
(`buffsPets`, drawn with the overview's `OnSwitch`; the overview's pane only), every other power one
that does nothing, drawn like the rest so the names line up and greyed out under the pointer.
Attacks and other powers read alike: the name, then the power info's effect lines. A power's name
shows its power info on hover or keyboard focus (`useHover.petPower`), a long press on a phone
(`PhoneTooltipLayer`); a card cut short takes every wheel turn while it shows, at its end too
(`Floating`'s `lock`, `lockedTurn`), so the pane under it never scrolls away, and one that fits lets
the pane scroll. The pane closes on Escape or a click outside it, its pet's row included; the dimmed
backdrop takes the click, and the wheel, hovers and touches, so a click outside only closes it (the
owner's choice, as the enhancement picker's). A double-click's second click is ignored. It holds the
keyboard focus while open, and stays open
when the window crosses between the phone and desktop layouts. A pet's name in
the totals glows under the pointer. A heading's lettering (`TitleText`) lets clicks through to the
line under it, which its fill reaches over.
The engine is pure and synchronous; keep React and the DOM out of it.

The totals show the character in combat: what a fight stops (Hide's and pool Stealth's extra
defense, a travel power's speed) is left out until the Out of Combat switch at the totals' top is
turned on (`src/state/combat.ts`, in memory only: off on every visit, never in a build or a link).
The set finder reads its own state, in combat with travel and stealth counted. The rules:
`docs/game-rules.md`, "Combat state".

What the totals count by default (`defaultsOf` in `totals.ts`; every power can be switched per
build): autos and toggles on, clicks off, except
- the inherent utility toggles (Rest, Walk, Sprint);
- emergency toggles (`isEmergencyToggle`): ones that make their user untouchable, intangible or
  able to affect only itself while they run (Hibernate, Icy Bastion, Geode, Phase Shift,
  Personal Force Field, Nebulous Form), found from their effects;
- toggles that switch each other off (`exclusiveGroups`: a shared GroupMembership, as the game's
  `character_ShutOffAllTogglePowersInSameGroup` does): only the earliest picked is on. Switching
  one on in the overview switches the others in its group off;
- pet upgrades (`isPetUpgrade`: Equip Robot, Train Ninjas, ...) are on, though clicks: switched off,
  no pet gets them. A Mids import leaves them at that default (Mids leaves clicks out of its stats).

**Set finder (engine).** `src/engine/finder/` ranks *swaps* for a Homecoming build: pieces of one
enhancement set into slots one power already has. It never moves a slot or changes a power. Its
screens are described under "Set finder (screens)" below. The parts:

- **A search** (`FinderQuery`, `query.ts`): three priority rows, each a goal with an importance
  (Low 0.5, Medium 1, High 2, Critical 8). A row may hold an importance and no goal: it is not
  searched for (`chosenGoals`, which everything that reads the goals goes through), so one to
  three goals count. Picking a goal another row holds moves it there and empties that row, which
  keeps its importance (`setGoalAt`). Then the kinds of sets to add to uncommon and rare ones
  (PvP, seasonal, purple, archetype), an optional wanted bonus (a totals line key) with a depth
  (2 to 3 pieces, 4 to 6, anywhere), up to two additional bonuses, set categories or the powers
  to keep to (`powers`: entry key and power id, so another build's entry of the same key is not
  taken for it), crafted or attuned, and whether it is a budget search.
- **Units** (`goals.ts`): everything is counted in "typical bonuses". A stat's unit is the size of
  one typical set bonus in it, from the build statistics (`public/data/finder/stats.json`) for the
  build's archetype, or for every build when the archetype has too few. A goal is a bundle of
  stats and of *power channels* (what a power's own slotting does for its role: `singleTarget.output`,
  `heal.recharge`). A power with two roles (an attack that also holds) counts its output, accuracy
  and recharge in each, but its endurance cost once: each role stands for an even part of it. A
  chosen goal counts by its importance; what the search did not name counts a
  little when gained (`BASELINE`) and in full when given up (`LOSS_WEIGHT`). The part of a worth
  the search itself names (its goals and bonuses, without `BASELINE`) is kept apart (`asked`):
  without a wanted bonus a swap is listed only when it is a gain by that part alone
  (`Scored.asked`), so a Damage Resistance search never lists a swap that gives resistance up
  for regeneration or status resistance; what was not named only orders the list. The statistics only
  set units, the weight of each defense and resistance type within its goal, and the needs: they
  never decide which goal matters.
- **Quick figures** (`core.ts`): the full totals take milliseconds, too slow for every candidate.
  A re-slot of one power only moves what that power adds while it runs (`runningLines`), the
  bonuses its slots earn (`earnedBonuses`, then the rule of five against the rest of the build)
  and the running toggles' cost, so `FinderBase.delta` works those out with the totals' own
  functions and reads the rest from one `computeTotals`. A test holds the two equal line by line.
  Between candidates the search keeps what the slots can't change (`TotalsMemo`, set on the
  search's own totals state: the mods of a power that land, a piece's own mods, each piece's
  values in each power, the ED curves), so a candidate costs only what its slots change. The
  totals themselves never use the memo, and a totals state is taken only for the level and the
  combat state it was made for.
  A piece with an effect of its own counts once however many running powers hold it, as in the
  totals. Everything is worked out at the build's last level (its stop level, else 50), whatever
  exemplar level the build is set to show: sets are bought for the whole build.
  Gains past a cap count for nothing (`cappedChange`: the archetype caps and the 45% defense soft
  cap, `docs/game-rules.md`).
- **A power's own job** (`roles.ts`, `score.ts`): its roles come from the enhancement types it
  accepts and what its effects do. A change in its enhancement strength counts as the global
  bonus that would do the same for the build: the change times the power's share of the build's
  damage (or healing) per second in that role. A swap that leaves a power's output, accuracy or
  recharge multiplier a fifth lower or worse is marked down and carries a warning ("crippled"),
  whatever the goals are. A running power's buffs on its own user are in the totals lines already;
  the strength of one aimed at enemies or allies (a debuff toggle) moves no line and counts here.
  Only a click's recharge counts.
- **Needs** (`needsFor`): stats nearly every build of the archetype or power set holds (knockback
  protection). Falling under the typical amount is marked down and warned about.
- **The search** (`search.ts`): per power, its slots are ordered by what the build loses when
  each is emptied (empty slots first; a proc is given a set worth in the ranking, `PROC_VALUE`),
  a set's legal pieces by what each does for the power (procs last), and every piece
  count the search allows is tried. Pieces go in crafted at the highest level that works at the
  build's last level (set top, or build level plus the levels an IO works above the character),
  or attuned. A single piece is offered only for a unique piece's global. At 50 a Superior set
  stands in for its plain version. With a wanted bonus, a swap counts only when the stat rises
  under its cap through a bonus of the asked depth that the swap newly earns and the rule of five
  still counts. A swap's score loses a little for what its new pieces cost (`costPenalty`): per
  piece, `COST_STEP` times the log of `costOf`, a relative figure per set (on Homecoming the set's
  own in `SET_COST`, the cheapest way to get a level 50 piece, or buying it for an attuned piece;
  else, and on every other server, its rarity's in `RARITY_COST`). Six pieces of the dearest set
  lose about 0.1: enough to order two swaps worth about the same, never to hide a better one. The
  counts of a power and set are ranked and the best one stands for the pair, the list is sorted,
  and what the game would refuse (`enhRefusal`) on the build with every kept swap and the new one
  in is dropped; the pair's next best count then takes its place in the ranking (`insertRanked`).
  `searchSwaps` is a generator that yields once the build is read, after each set of each power
  and after each swap checked at the end, so a screen can spread the work and no step between two
  yields is long (about 10 ms for reading the build, a millisecond or two after). What it yields
  is the share of the work done, never going back: the powers take it to `POWERS_SHARE` (0.9),
  the last check of the ranked list the rest.
- **Budget searches** (the owner's ruling): salvage plays no part in a search unless the player
  ticks Budget. A budget search counts the dearest invention salvage (the top of the three tiers,
  which the game's data calls rare) that the swap's new pieces need: `dearSalvage` reads each
  piece's recipe at the level it is placed at, and `budgetCharge` takes `BUDGET_STEP` typical
  bonuses off the score for each one, after letting one off for a swap that leaves its power a
  full set (`BUDGET_FULL_SET`, 4 pieces of the set or more, the ones it held already included).
  So no dear salvage is cheapest, one for a set of four or more is as good, and one for two or
  three pieces (or any more) has to be earned by what the swap adds. This charge comes on top of
  the set cost above (`costPenalty`), which every search has. A budget search leaves out PvP,
  purple and archetype sets and attuned pieces, whatever the query holds (`setWanted`,
  `searchSwaps`); seasonal sets stay in when asked for (`BUDGET_TAG`), as anyone can earn them,
  and take no salvage. The form says the same: ticking Budget unticks every other set option but
  Seasonal and turns them off. With no recipes to read (a game version without a recipe file, a
  failed download) a rare set's piece counts one and any other none; with them, a piece they have
  no recipe for at its level is bought whole and counts none. The pieces of a set
  are ordered with the same charge, so a piece that needs dear salvage is placed only when it
  adds more than the swap would pay for it (nothing for the one a full set has let off). With a
  wanted bonus every swap that gives it is listed, as in any search, so the charge can take one
  below zero: it stays, at the bottom.
- **Kept swaps** (`pending.ts`): a list beside the build, one per power; the build the planner
  holds is never changed by a search. A search given kept swaps ranks against the build with them
  in; a power that has one is searched from its own slots, so a new swap replaces the kept one.
  A swap records the power's slots as it found them (`before`): one made for another build, or
  before the player changed that power's slots, is left out and named in the result (`stale`);
  so is one that places a piece the game data lacks, and one the game would refuse with the other
  kept swaps (`refusedSwaps`, looked at again until it takes what is left). The store says so in
  its note. `applySwaps` copies the build once for all
  the swaps (`setEnhs` in `actions.ts`), not once a piece.
- **Gains and losses** (`diff.ts`): for a hovered swap or the summary, `buildDiff` compares two
  full totals and the changed powers' own numbers (`slottedNumbers`: damage, heal, accuracy,
  endurance cost, recharge time with the build's global recharge). A caller comparing one build
  with many hands the "before" totals in, worked out once. A figure past its cap also
  carries what it holds before the cap (`rawBefore`, `rawAfter`), a row is kept when only that
  moves, and `atCap` marks a stat at its cap (defense: the 45% soft cap, which has no cap to
  show; max HP glows standing at its cap, regeneration and recovery only past theirs). A damage
  bonus of a type none of the build's own powers deal is marked `unused` (`dealt.ts`: the powers'
  effects, the powers they execute or redirect to and their pets, pseudo-pets and real ones; not
  Brawl, not slotted procs). A pet's damage is in files the app never waits for: with a power
  that makes a pet whose powers are not at hand nothing is marked. Each damage proc a changed
  power holds on either side is a row of its own: its damage a minute, named with its rate
  (`procs.ts`, `docs/game-rules.md`; two of one proc and type in a power are one row). A click
  power whose slots stay is listed too when the build's recharge moves and it holds a damage
  proc.
- **Warnings** (`warnings.ts`): a need dropped ("below the N suggested for this build": the
  amount is the research statistics' median, or 8 for knockback protection, `KNOCKBACK_NEED`;
  the sentence does not speak of other players' builds), a gutted power (its output or accuracy; a power slotted for less recharge is marked
  down in the ranking but is the player's choice, so it is no warning, and its recharge time is
  in the gains and losses), a unique piece's global taken out, a proc without numbers taken out (a damage proc shows in the gains and losses), a bonus
  past the rule of five, and a stat that was at its cap (defense: the soft cap) and falls under
  it (`capLost`). A gain past a cap is no warning: the list shows it as "cap (actual)".

**Set finder (screens).** The pane is `src/ui/screens/SetFinder.tsx`, over the build overview
like the enhancement picker (the whole screen on phones, with Search / Results / Kept / List tabs).

- **Opening.** An icon button (the invention tutorial's badge, from the client's art) right of the
  overview's origin and archetype label, and a row in the phone menu, both for Homecoming builds
  only. They set `finderopen.ts`'s flag; `App.tsx` (`FinderPanel`) then downloads the pane and
  the finder's engine as their own chunk, so neither is in the page's first download, and asks
  for the build statistics alongside (`askFinderStatistics`; the finder's state joins that
  download). While the code is on its way a line says so after a moment (`FinderWait`: a box
  drawn over the overview and under its tooltips; the overview around it works as before) and
  Escape gives the wait up. A phone has no Escape: there a tap on the box does, and the box says
  so; on the desktop the box takes no clicks. A failed download closes the pane with a notice,
  and the next opening tries again; one that fails after the player gave the wait up says
  nothing. The notice says to check the connection and, if that is not it, to reload the page: a
  page left open across a deploy asks for the old release's file, which is gone. Leaving the
  overview closes the pane (`App.tsx`), so it never comes back on its own.
- **State** (`src/state/finder.ts`, not saved, never in a link): the statistics
  (`loadFinderStatistics`, fetched once from the data folder and checked down to every number a
  search reads), the search as the form holds it, the last result, the kept swaps, and a share
  link to the build with them in. The statistics and the recipes download under a watch like the
  page's other files ("Loading" above: a file that gets no answer is asked for again alongside),
  and one that has stalled is given up and asked for afresh the next time the player asks: the
  pane opens (the statistics), or the shopping list opens, Search is pressed or Budget is ticked
  (the recipes). While the pane or the list stays open, a download that has had nothing arrive
  for `GIVE_UP_MS` (15 s) is given up and told like any failed one (the pane says to open it
  again; the list names every piece as an enhancement), so "Loading" never stands for good. A
  search runs the engine's generator in slices of about 12 ms, each on the page's next turn
  (`afterTurn`: a message the page sends itself, since browsers hold chained timers back to 4 ms;
  a tab that is not showing keeps to timers, which the browser slows there on purpose, and what
  waits on one runs as soon as the tab shows again), so the page keeps responding, and a newer
  search makes an older one give up; so does closing the pane.
  A budget search reads the game version's recipe file (`wantRecipes`, the download the shopping
  list uses; no other search asks for it): ticking Budget starts the download, and a search the
  player starts waits for it, for `RECIPES_WAIT_MS` (10 s) at most; when the download fails or
  takes longer the search still runs, the salvage guessed from each set's rarity, and a red line
  says so. It waits for the download that settles it: one given up meanwhile for a fresh one
  (the list opened, Budget ticked again) passes the wait on (`recipesSettled`). Only Search asks
  again for a download that failed or stalled: a list ranked again after a kept swap goes by the
  recipes as they stand, and waits only for what is left of the wait of a search the player
  started that is still waiting (`recipesDeadline`). Keeping or letting go
  of a swap ranks the list again (`rerank`), for the search the list was made with, or the one
  being worked on while a search runs; with no list yet, nothing is ranked. The form may have
  changed since, even to one that can't be searched, and only Search takes the form. A list
  names the search and the kept swaps it was made with (`searched`, `searchedKept`) only once it
  is shown, so a search given up or failed leaves the old list marked out of date. While a search
  runs the list on screen is the old one, so nothing in it can be kept, and a swap is only kept
  when the game would take every kept swap together (`swapsLegal`). Letting a swap go lets go of
  the kept swaps the game would refuse without it as well (one put a unique piece where the other
  had taken it out), and the note names them: only the swaps the game refuses go
  (`refusedSwaps`), whatever order they were kept in, and what is left is looked at again until
  the game takes it all. A refusal, a search that failed (details in the console; the pane never stays "Searching"), or a link that could not be
  written shows as a red line in the pane (`note`). Search clears it; a list ranked again after a
  kept swap changed leaves it, so the line that names the swaps let go with another stays. Any change to the build (an edit, another
  build, the swaps applied) clears the results and the kept swaps: they belonged to the build as
  it was. The form is kept, less what the new build's lists can't show (`fitQuery`; a bonus the
  new list names by another key of the same kind is carried over to that key, and picked powers
  the build no longer has in the same place are dropped). The lists' order (`sort`) is kept too.
- **Priorities.** Three rows of native selects. A goal another row holds is still offered, tinted
  and named with its row ("Defense (priority 2)"): picking it moves it.
- **Powers to consider.** "< Select powers to use >" (in the Set type box, under "Any set type"; "< Change selected
  powers (N) >" once powers are picked) puts the pane out of
  the way (`finderopen.ts`: `picking`, `chosenPowers`; the pane stays mounted, so a search is not
  lost). On desktop the overview's totals box shows, in place of the totals, "Select Powers to
  Consider", the powers picked so far (each with its icon, in the order picked) and Done, pulsing
  like the options window's Apply Now (`InfoButton`'s `pulse`) (`PowersToConsider`,
  `FinderPicking.tsx`, outside the pane's code); the rest of the stage, outside the power sets and
  the totals box, is blurred and takes neither hover nor click (`PickingBlur`). On phones a box drawn like
  the slot screen's Slots Available (red until a power is picked, then green) with Done beside it
  takes the place of New Build and Save / Share (`ChoosePowers`, `chooseBox` in
  `finderchoose.ts`), and the Totals tab lists the powers picked. Picking again lists the powers
  already picked. On the overview a click on the bar of a power a set can go into picks it or lets
  it go (a picked bar is lit half again as bright with its skin's glow around its shape: sapphire,
  a bright red or amber, CheckBar's `glow`); any other bar is refused (`flashLocked`, "Takes No Sets", with that refusal's sound
  alone). Nothing else on the overview answers meanwhile (`PickGuard` in
  `src/ui/screens/overview/PickGuard.tsx`: a click, a right click, Enter or Space reaches only
  the power bars, the phone's row of tabs and the list of picked powers with its Done), since a
  changed build drops the finder's kept swaps and results and another screen would leave the
  picking behind: the level orbs, the title's rename, New Build, Save / Share, Origin / Alignment,
  the slot rings, the on/off switches, the exclusive toggles' boxes and the pet pane's switches do
  nothing, and the phone's menu stays shut and says why (`Settings.tsx`). Done takes the
  keyboard's focus as the pane goes, the box is read out with the count of picked powers, and each
  bar's text says what a press does. Scrolling, hover texts and long presses stay. Done or Escape
  (`finishPicking`; the pane takes the powers as `pickingDone` comes back) brings the pane back
  with the picked powers as the search's `powers` (none picked: every power again); the box then
  reads "( Use the N selected powers )" with the powers' names under it in the overview's three columns
  (primary, secondary, the rest). Picking a set type or every set type searches every power again
  but keeps the powers picked (`chosenPowers`), offered as "( Use the N selected powers )" until Reset or a
  reload; closing the pane keeps them too, and the pane offers only those the build still has.
  Closing the pane ends the picking, and so does any change to the build.
- **Lists.** The kept swaps come first, each with its box ticked (untick to let it go), then the
  results: each set shows its best placement, the others folded under it. A row is the set, its
  piece count, its levels and "into <power>" on one line, with the pieces' icons under it. The label at the top
  right steps the order (`nextSort`, `sortSwaps`): Default (a dash), by the power's name A to Z
  and Z to A, by the fewest and the most pieces (the list's "x4"), with the scroll bars' arrow
  for the direction; in any order but the default every placement is a row of its own, and the
  kept swaps are ordered the same way (the phone's Kept tab too). A line says so when the
  form, or the kept swaps (a ranking given up or failed), have changed since the list was made.
  Pointing at a swap (tapping it, on a phone) shows its net gains and losses from `buildDiff`:
  what a result would change on top of the kept swaps, or what a kept swap is adding. A row whose
  change is too small to show in its figures as written is left out (`shownDiff`). The hovered
  row is in `hover.ts` (`swap`, desktop only), so only the gains and losses pane redraws; it is
  cleared when the pointer leaves the lists (not each row: between two rows the pane keeps the
  last one), when a list is ranked again, and when a box is ticked, as the row moves to the other
  list with no mouseleave (the keyboard's place goes with the box; a box let go is off while the
  list is ranked again, so there the row's name takes it, or the lists when the row is gone). A
  row is drawn again only when what it shows changes, and the pane's parts each read what they
  draw from, so a click on one row or a change to the form does not draw the lists again. The
  gains and losses of a result are taken against the build with the kept swaps in, whose rules
  and totals are worked out once for every row pointed at. The search's progress
  redraws only its own label. With nothing pointed at, the pane shows the kept swaps together
  against the build as it is. Figures are written as the totals pane writes them (mph, ft, per
  second). The powers the change re-slots come first, each under its bar as the overview draws it
  (`PowerHeading`: a `CheckBar` with the power's icon, a picture only), with its own
  figures (the better ones, then the worse); the totals' Net Gains and Net Losses follow, and a
  power the change only reaches through the build's recharge (`PowerDiff.slotted` false: its
  procs fire more or less often) is listed inside them under its name. A figure standing
  at its cap glows amber (`atCap`, `wasAtCap`), or purple at defense's soft cap (`softCap`), and a stat past its cap is written as the
  character sheet writes it, "cap (actual)": into the cap `old -> cap (new)`, staying past it
  `cap (old -> new)`, out of it `cap (old) -> new`. Damage bonuses marked unused fold into one
  greyed "Unused Damage" row that opens on a click (closed again for the next swap shown). A
  damage type is used when one of the build's powers deals it (`damageTypesDealt`, `dealt.ts`):
  its own effects, the powers it executes or redirects to (a Titan Weapons attack, a snipe's
  quick form), and its pets, pseudo-pets and real ones; inherent powers and procs don't count.
  A pet's powers are in the pets files, which the app never waits for: until they are at hand
  nothing is called unused, the pane asks for the real pets file when a build needs it
  (`requestHenchmen`) and reads again when a file arrives. What a swap takes out is said in short
  (`replacedLines`, `labels.ts`): a whole set as its count ("Crushing Impact: 6/6"), two or more
  pieces of a set by their short names on a line of their own ("Power Transfer: EndMod,
  Dmg/Rech"), everything else on one last line ("IO: Rech, Lockdown: Acc/Rech"). A proc's row has a tooltip saying which figure is
  its rate and which its damage a minute.
- **Applying.** "Apply to this build" asks first (`askConfirm`, naming how many enhancements are
  replaced), then makes the new build, and only then puts the pieces on the shopping list and
  calls `setBuild`; if the kept swaps changed while the question was up, or the game would not
  take them together, or the build could not be made, nothing is applied and the note says so. "Open as new build" is a plain link to the share link the store
  wrote (`target="_blank"`, the player's own click, an address the code built), so the build in
  hand is left alone and no pop-up blocker is involved.
- **Phones** have no hover text, so a long press stands in for it (`pressText`, `hover.ts`): on a
  swap it lists the pieces by name, on a tick box it shows the hint, on a shopping ring the piece's
  name and what a tap does, on a set's bar what a tap does. The pane draws its own
  `PhoneTooltipLayer` for these; the overview's is under the pane and is not drawn once the pane
  is (`panelDrawn` in `finderopen.ts`), except while powers are picked on the overview. While the
  pane's code downloads the overview is still the screen in view, so it keeps its own (the pane
  says it is drawn before its first frame is painted, `useLayoutEffect`). A tap beside the
  phone's pane does not close it (the pane fills the screen but for a strip under it). On desktop
  a click beside the pane closes it only when the press began there: one that began in the pane
  (dragging a scroll bar, selecting text) and ends beside it does not. Which sets show their other
  placements ("Show N other placements") is kept while the pane is open (`unfolded` in
  `finderopen.ts`), so a phone's tabs and picking powers do not fold them again.
- Another server's build gets a plain sentence instead of a search (`finderProblem`). Every
  Homecoming game version is searched with the one statistics file. It is keyed by internal names,
  and a search reads only each archetype's stat values and the needs of the archetype and its two
  power sets from it; which sets exist and what a power takes come from the build's own game data.
  So a build on an older patch, or on a patch newer than the last research run, is searched like
  any other. An archetype the statistics never saw gets the all-builds values, and a power set
  they never saw has no needs.
- **Shopping list** (`FinderShopping.tsx`; the "Shopping List" button on desktop, the List tab on
  phones; both are off until there is something to list: a kept swap, or items the browser keeps
  from swaps applied before). It shows what the browser keeps (`src/io/shopping.ts`: localStorage `hcp.shopping`, one
  list per server, enhancement ids with a level and an owned mark, at most 600 items, every entry
  checked when read) and, after it, the pieces the kept swaps would bring in (`swapItems`: a piece
  going into a slot that already holds that enhancement is not one). A kept swap's pieces are only
  shown: they join the stored list when the swap is applied or the changed build is opened in a
  new tab, once (`settled`), so a swap let go leaves nothing behind. The list is never part of a
  build, a saved build or a link, and stays until "Clear list" (which asks first; the kept swaps'
  pieces then show again as not stored yet). Opening the changed build means a click or a middle
  click on "Open as new build". The link has no menu of its own in the planner: the stage keeps
  the right click, and a phone's long press, for itself (`Stage.tsx`). A link dragged to the
  browser's tab bar opens the build without adding to the list: the page can't tell that from a
  drag that is dropped nowhere.
  - A list stored in a later form than this release writes (its "v" past 1, a newer release in
    another tab) reads as no list and is never written over: the write is refused as one the
    browser refused, so no server's list is lost. A release that changes the stored form raises
    "v".
  - Tabs share the stored list. A change made in another tab is shown at once (the `storage`
    event, `shoppingChangedElsewhere`), and marking a piece reads the stored list first: what
    another tab added is kept, and when the list is no longer the one shown, nothing is marked and
    a line says so. If the browser refuses to store the list, a line says so and that server's
    list lasts as long as the tab (`unsavedFor`): until a write works again it is the tab's own
    and other tabs' changes are not taken in. When that happens on Apply, which closes the pane,
    the planner's own notice says it (`notify`); a refused "Clear list" says the stored list will
    be back.
  - On desktop, Escape in the shopping list goes back to the search; a second Escape closes the
    pane.
  - Each set is a bar with its pieces as rings, like a power on the overview. Clicking a ring marks
    that piece owned (greyed out); clicking the bar marks them all, or none when all were. A bar is
    drawn again only when its own pieces or marks change (`sameBar`), and the desktop's two halves
    read one list (`useShoppingList`, once).
  - What is still needed comes from the version's recipe file (`src/data/recipes.ts`, downloaded
    when the list first shows or a budget search first runs, shape-checked, and used only with its
    own game version's data): a crafted piece needs the dropped recipe of its level and that
    recipe's salvage, added up; a piece no recipe makes (attuned, winter and archetype sets) is
    listed as an enhancement to buy. A version the site has no recipe file for (an approximate one)
    lists every piece that way and is not asked for again; after a download that failed, the next
    opening (or budget search) asks again. A web page for an answer is "no recipe file" when it is
    the site's own (`OWN_PAGE_MARK`: a dev server or a local preview answers any address with it);
    any other page is a failed download (a network's sign-in page), read through the watch like
    any file (`heardText`), so one that stops arriving is given up. The site itself answers 404
    for a file it lacks; "no recipe file" for any version but an approximate one is a failed
    download (a network's filter answers 404 too), asked for again next time. The overview's copy
    keys do the same: such a copy goes without recipes and the next one asks again. A recipe's
    row shows its set's round icon alone, an enhancement's row the framed piece.
  - Desktop only: the auction house lines (`auctionLines`) join names with commas into lines of at
    most 128 characters, the search box's limit; the search lists every item whose name holds one
    of the words (`uiAuction.c` `setSearchText`). A recipe's name goes without its "(Recipe)"
    ending, and its level is the player's to set in the auction house. Phones show no lines: text
    can't be pasted from a phone into the game. The limit is from the game's source; on
    Homecoming the owner got 8 names (123 characters) into the box and no further one
    (checked in game, November 17, 2026).
  - Desktop only: with the pointer over an enhancement of the list (a piece's ring, or a row
    under Recipes or Enhancements; `hover.ts`: `shop`), the copy keys (Ctrl+C, Cmd+C) copy the
    search for that enhancement alone (`itemSearch`): its recipe and that recipe's salvage as one
    auction house line (two for a long recipe), or its own name when no recipe makes it. A line
    under the sets says what was copied.
  - The same on the build overview (`useCopyHoveredSlot`; desktop, and only where the set finder
    shows: a Homecoming build): with the pointer over a filled slot (`ringTooltip`),
    the copy keys copy that enhancement's search, at the level it is slotted at. The recipes are
    downloaded when a filled slot is pointed at, apart from the finder's own copy of them (the
    finder's code is not loaded for this); keys pressed before they are in copy when they arrive.
    A copy that fails (the download, or the browser refusing the clipboard) is said in the red
    notice, and the download is tried again at the next slot. An enhancement in no set (a common
    IO, an SO) has no list and keeps the browser's own copy. Nothing is heard under the
    enhancement picker or while the finder's powers are picked.
  - Both hear the keys through `listenCopy` (`src/ui/copyenh.ts`): the page's `copy` event is
    answered with the text itself, which asks no clipboard permission; a browser that sends no
    `copy` event with nothing selected still sends the key press, and the text is then written
    to the clipboard directly. Selected text, and a text box in use, are the browser's to copy.

The numbers marked `UNCONFIRMED` in the finder's source are defaults waiting for the owner's
ruling.

**Builds.** A `Build` (`src/engine/build.ts`) stores ids only:

- archetype, origin, alignment, primary and secondary;
- 24 picks with their slots and enhancements;
- auto-granted powers' slots and on/off switches;
- an optional stop level (`endLevel`) and the game version (`dataVersion`);
- the pet pane's switches (`petOn`: pet power full name -> on), only those changed from their
  default. A share code carries them in an optional field at its end, written only when there are
  any, so every other build's code is what it was; `checkBuild` keeps the well-formed ones (a dotted
  name, a boolean, at most 64).

It is persisted per browser tab (sessionStorage, with a localStorage fallback for new tabs:
`src/state/store/remembered.ts`). A use of localStorage or sessionStorage goes through `tryStorage`
(`src/io/storage.ts`), which comes back with a fallback when the storage is blocked or what it
holds cannot be read. Two things keep their own code: the crash screen, which imports nothing of
the planner's, and the saved builds in IndexedDB (`src/io/library.ts`). It
is mirrored into the address bar as `#b=<share code>` with `history.replaceState`, so a reload or
a copied address brings back exactly that build. The tab title names a named build
("HCP: <name>", `src/state/tabtitle.ts`), so a bookmark carries the name too.

**Shorter share codes: an experiment, not shipped.** A test-only prototype (November 23, 2026,
never merged) packed the same fields as `src/io/share.ts` in bits and measured four savings, one
after another, on five forum builds from `tests/fixtures/builds/`:

- Exp-Golomb numbers instead of bytes;
- levels derived from the level schedule and the slot before (an IO level predicted from the last);
- a power named by its power set and place in it, and an enhancement by a per-build table of sets
  and its piece letter;
- the game version as its place in `versions.json`.

The codes of the time were 635-675 characters. Packing in bits alone made them 576-610, deriving
the levels 424-464, the set tables 335-383, and the version index 330-378 (42-49% shorter).
Deflate on top of the bits saved nothing, and came out a few characters longer. Every step kept the
owner's requirement: one build gives one code, and the short code and the full `#b=` code open the
same build and turn into each other exactly. Nothing of it is in the planner. A shorter code would
have to be a new form beside today's, which must keep opening as it does (AGENTS.md, "In
production: links never break").

**Store and screens.** `src/state/store.ts` (zustand) holds the game data, the build and the
level-up flow. The flow is a wizard from level 1 to 50, or one level reopened from the overview
(`mode: 'edit'`, Cancel restores the original). A Respec build (New Build's Build Type,
`Build.respecTo`) walks its own order instead (`respecSteps()` in `src/engine/schedule.ts`):
every power first (level 1's secondary before its primary), then one slot screen where any power
may take any slot, as Homecoming's respec does (`docs/game-rules.md`, "Respec order"). An
Arachnos Soldier or Widow can only train to 24 through a respec, so their builds start as Respec
builds to 24 at least (`startBuild`, `respecOnlyNote`; New Build greys Leveling for them). Screens read the store with narrow
selectors (`useShallow`) and call its actions.

**Swapping a power.** Any pick can be reopened from the overview, enhancements or not, from its
power bar (one flagged in red too, so the rule it breaks can be fixed: `CheckBar`'s `fixable`) or
its level orb, which reopens every pick of the level in turn (level 1: its primary power, then its
secondary, or the other way round on a Respec build, as its respec asks them; `LevelContext.then`, carried through a swap's question and freed-slot screen; Cancel stops
there, keeping the picks already finished). Finish swaps it (`swapPick` in `src/engine/actions.ts`,
called by the store's `finishSwap`): the pick keeps its slots and the enhancements the new power
takes; the rest are dropped, slots past the new power's maximum (all of them for a power that takes
none) are freed, and powers the old one granted go with their slots. When that drops or frees
anything the store asks first (`askConfirm` with `sections` listing what is dropped and kept, and
the power names in the game's yellow through `highlight`); Cancel stays on the power screen. Freed
slots are placed on one slot screen holding just them (`LevelContext.freed`, a one-step `flow`), each
keeping its level: a slot can only go on a power owned by its level (outside a respec), and Cancel
there undoes the whole swap.

A power the build takes at a later pick (one the overview shows: not past its stop level) is
offered on a reopened earlier one when it could be taken there with that later pick empty
(`earlierOption`; otherwise it stays greyed, the reason in its tooltip). Taking it
(`takeEarlierFlow` in the store) depends on where the later pick is:

- **Outside a Respec build's respec** (a leveling build, or a Respec build's picks past its respec
  level, `inRespec`): the earlier pick's power moves up to the later pick (`moveLater`), keeping the
  slots gained at that level or after (or in a respec), and so do the powers it grants; the earlier
  ones are freed. When it can't be taken there, the swap is refused with the reason (`tell`).
- **Within the respec (or an earlier pick that held nothing):** the later pick is emptied
  (`takeEarlier`), the old power's enhancements are dropped, and the player chooses that pick again
  (the old power offered first, `LevelContext.chain`), then places its freed slots. Advanced Respec
  skips the question and says how many enhancements were dropped (`notify`). The pick chosen again
  may itself take a power the build has later still: the move starts from the swap so far, the
  chain goes on to that pick, and the freed slots gather until they are placed.

Within a Respec build's respec, where the planner picks slot levels itself (the respec's slot
screen, a swap's freed slots), the respec's empty slots are booked again afterwards
(`rebookRespecSlots`), so a slot sits at or after its power's level whenever the respec's levels
allow it; a slot holding an enhancement keeps its level, and a slot level reopened from its orb
keeps the level the player placed. Such screens reopened from the overview carry the respec's own
title and "Current Respec Level" line.

A swap never breaks another pick: a power whose swap would leave a later pick, keeping its power,
breaking a rule it met before (a pool prerequisite gone: Evasive Maneuvers without a second Flight
power) is greyed on the power and pool screens, its tooltip naming that pick (`swapOption`,
`swapBreaks`, checked on the picks Finish would make, `swapPreview`, with `brokenPicks`); Finish
refuses it too, Advanced Respec included. The player changes the later pick first. The screens
check only the picks from the swap's level on that can break (`brokenPicks`' quick check, once per
screen); Finish checks every pick, so a rule the quick check misses still can't break one. The power
screen's Totals show the build Finish would make (`previewBuild`). Once a swap is confirmed, the
screens after it (choosing a pick again, freed slots) say "Undo Swap" where they'd say Cancel;
Finish with freed slots no power can take asks first. Advanced Respec ignores a click within
`AUTO_GAP_MS` of the last one it moved on from (`autoAdvanceReady`), so a double-click doesn't also
take a power on the next screen.

**Moving a slot.** The power's own slot (ring 0) never moves: the game gives it with the power and
removes only bought slots. A bought slot moves itself, at its own level, however it is moved, and
every other slot of the power stays as it was. Where it shows on the new power is a position: the
game keeps no level for a slot and adds a bought slot after the others (`power_AddBoostSlot`), but
the planner keeps each power's slots in level order, so the piece moves instead (`shiftPiece`: one
ring's piece to another ring, the pieces between closing up, every slot keeping its level). A slot
dropped on a ring takes that ring's place; one dropped on the power's bar, or placed from the phone's
Move Slot, goes last. Which pieces an Exemplar level keeps can change with it.

On the desktop a bought slot is dragged on the overview by a mouse or pen (`SlotDrag.tsx` in
`src/ui/screens/overview/`: the drag's own small store, so the pointer redraws only the ring under
it; `moveSlotTo` in `src/engine/actions.ts` makes the move). A power that can take it
(`BuildRules.slotBlock`: owned by that level outside a respec, not full) glows while it is dragged,
and one that can't flashes why on its bar when it is let go there. The ring dragged from pulses
(`DragSource`), a pulsing upright bar on the power under the pointer shows where the slot would land
(`DropMarker`: before the ring under the pointer, or after the last ring over the bar), and no
hover box shows while it is dragged. A slot that lands plays the slot screen's sound and its
electric crackle on the ring it lands in (`LandFlash`, the slot screen's `ElectricFlash`). Escape, a release over no power, a
cancelled pointer or the window losing focus leaves it where it was. Its enhancement goes with it
when the new power takes it (`enhRefusal`); otherwise the overview asks first and the slot goes empty. The
question ("Move Slot Confirmation", `moveQuestion`) names both slots by power and ring number and the
piece dropped; for a type the power doesn't take it gives both sides (`typeMismatch`: a set piece's
set type against every set type the power takes, any other piece's enhancement types). Within a Respec build's respec
the empty slots are booked again afterwards. A click without a drag still opens the picker.

A finger doesn't drag: a picker opened by a touch (on a phone, or on the desktop layout of a touch
screen) has a Move Slot button, greyed on the power's own ring. It takes the slot the picker was
opened on off the power (`takeSlot` in `src/engine/actions.ts`, the store's `moveSlot`). The slot is
placed on the same one-slot screen as a swap's freed slots (`LevelContext.freed`, with
`LevelContext.moved` naming the power, the ring and the enhancement), which says Cancel, not Undo
Swap: Cancel (or Escape) puts everything back and opens the picker again on that ring
(`pickerAgain`). Until the slot is placed, the screen still draws it on its ring, with its
enhancement and the drag's pulsing light (`.drag-source`), and the rings after it keep their places.
The screen opens with it in view: on a phone, on the tab of its power, and the panel scrolled to it
(`GameScroll`'s `reveal`).
While the screen shows, the enhancement sits in the slot placed when that power
takes it (`previewMove`, which `previewBuild` calls), so the totals count it. Finish
(`finishMove`) keeps it there; when that power can't take it (`enhRefusal`), it asks first and the
slot goes there empty. Finish with the slot not placed at all (no power can take it) asks before it
is left off the build, naming the enhancement, whatever the screen's slot count says. A moved slot
is one the build already holds at its level, so a move leaves that level's count as it was:
`slotBlock` skips its slots-left check for one (`moving`), and a level an import over-booked, or
one that grants no slot (the build flags both), keeps its slots movable, on the phone's screen and
in the desktop's drag alike. A moved slot placed is the power's last ring in the preview, whatever
its level and with its enhancement already in it, so the screen leaves that ring out of the
power's own and draws the pending ring beside the bar in its place (`ownedRings`). A respec's slot
moved before its powers are all chosen is refused with the same
notice as its level orb (`editSlots`). The enhancement goes in before a respec's slots are booked
again, so the moved slot keeps its place.

**Advanced Respec** is a browser setting (`advancedRespec`, localStorage `hcp.advancedRespec`),
not part of the build: the tray's "Respec: Normal / Advanced" button (phones: the menu pane)
switches it, and so does a second click on New Build's ticked Respec bar (a double-click switches
once). While it is on, New Build's Respec box crackles (`BulbSpark`, the slot screen's
`ElectricFlash` looping), and switching it on from the tray there ticks Respec. For a Respec build
it makes a click on a power (or a pool power) take it and move on, and swaps ask nothing.

**Placing enhancements.** The picker's "Max Slot/Build Level" is a browser setting too
(`enhAtCap`, `hcp.enhAtCap`): pieces go in at `capLevel` (the set's top, or the build's last level
plus `levelsAbove`, whichever is lower), and on reaching the overview from leveling (the end of
the walk or View Build) every crafted piece below its cap is raised to it (`raiseToCap`; none is
ever lowered). Its frames, tabs and level box follow the build's skin. Ctrl+Click (phones: Select several) chooses several pieces, up to the clicked slot
plus the power's empty slots; Place fills those slots left to right in the list's order, so no
piece already slotted elsewhere in the power is replaced. On a phone a long press on a piece ticks
Select several with that piece in (with a single slot to fill it just chooses the piece). A set's name shows the set's bonuses (`SetDetails`): beside the
pointer on the desktop (`useHover.boostSetTooltip`, `BoostSetTooltipLayer`; not while tooltips are Disabled), in a
long-press box on a phone (`PressTooltip` kind `set`, `PhoneBoostSetTooltipLayer`, drawn inside the picker
because the picker covers the overview's own layer). The bonuses light up as the totals would count them (`boostSetBonusLines` in
`engine/boostsetbonus.ts`: distinct pieces that work at the level, the rule of five) for the power as it
is and as it would be once the chosen pieces are placed where Place puts them (`placements` in
`engine/placing.ts`, which Place itself uses): one it already earns glows green, one the chosen
pieces would newly earn is lighter and glows stronger, and one it would lose reads as not earned
(`BonusLines`). Phones also get the categories as one row that scrolls sideways
(`PhoneTabStrip`), the set names in a rounded box of their own (as tall as its list, up to 45% of
the list area), and details without the piece's icon and name.

**Slotted bonuses.** `powerInfo` marks each stat row and effect line that the power's own
enhancements change with their strength after ED (`InfoRow.bonus`, `InfoEffect.bonus`), set where
the row is written from the same strength. A damage line's is its own enhancement, never the
build's damage boosts; the Average Damage row's is read back from the damage (enhanced over base),
so it is lower than the lines' when part of the damage takes no enhancement (a pet's). The Advanced tooltip and the phone's long-press info print it at the right
end of its row, with no label (`AdvancedInfo`, `InfoBlocks`' `bonus`); a power with nothing slotted
has no such column, nor one whose enhancements change no number.

**Stage.** Every screen draws on a fixed stage scaled to the window with CSS zoom:

- Desktop is 2000x1125, for landscape windows at least 768px wide.
- Narrower or portrait windows (phones, upright tablets) get a one-panel-at-a-time phone layout.
  Its stage is 667 wide and shaped like the window, at least 1067 tall (`src/ui/stagelayout.ts`):
  1.5x the size of the original 1000-wide phone canvas, so the game's bars are about 33px on a
  phone. Phone screens lay out from
  `src/ui/components/Phone.tsx` (`phoneGeometry`, `phonePanel`, `phoneDescription`, `PhoneTabs`). Tabs are
  always one row: up to three share it, more (the overview's four, the set finder's, New Build's)
  slide sideways as the enhancement picker's categories do (`PhoneTabStrip`), each tab as wide as
  three and a third fit, so the cut-off one shows there is more.
- A touch screen held sideways and shorter than 500px shows a "turn your phone upright" message.
- Phones have no hover: a long press (`longPress` in `src/ui/press.ts`) shows the tooltip
  instead. Clickable chrome takes `pressKeys` for keyboard access.
- Positions come from the client's virtual 1024x768 layout through `vx` / `vy` / `vs` in
  `src/ui/skin/metrics.ts`. Comments cite the client source each number comes from (for example
  `uiLevelPower.c`, `uiLevelSpec.c`, `uiPowers.c`).
- The owner compares visuals with in-game screenshots taken at 3840x2160 (in `IGNORE/`).

**Pop-ups and hovers.**
- Every pop-up closes with Escape (`useEscape`). The one exception, the owner's choice: a `tell`
  with `wait` (the "Invalid power sets" warning) takes neither OK nor Escape until its countdown
  ends, and a dialog asked for while it is up waits for it to close instead of replacing it.
- A pop-up whose overlay holds its panel (the build menu, the enhancement picker, the set finder)
  closes on a click outside the panel only when the press began outside it (`closeOnOutsideClick`,
  `src/ui/outsideclick.ts`): a drag from the panel that is let go outside (selecting text, moving a
  scroll bar) ends in a click on the overlay and leaves it open. The press is heard as a pointer down,
  which a game scroll bar's thumb does not take away as it does the mouse down. A pop-up drawn over a
  `Backdrop` needs none of this: the backdrop sits beside its panel, so such a drag never clicks it.
- Questions use `askConfirm` (or `askChoices` for rows of options, `askThreeWay` for two ways
  forward and Cancel; Cancel has the keyboard focus, so Escape and Enter stay); messages with one OK button
  use `tell` (its optional `link` makes one phrase open a fixed https page in a new tab, as the
  Patron note links the wiki; its optional `wait` greys OK for that many seconds, counted down
  on the button); refusals use `notify` or `flashLocked`. The server list is `askServer`.
- Hover state (tooltips, glows) lives in `src/ui/hover.ts`, so a hover redraws only the piece it
  affects, never a whole screen. Keep it that way.
- A desktop tooltip taller than the stage (Spotlight's Advanced tooltip) is cut to the room above
  the Back / Finish bar and scrolls with the mouse wheel and Page Up / Page Down while it is shown.
  A wheel gesture stays with what it started on until the wheel rests, as browsers latch one: one
  that starts on the tooltip stops at its end, and one that starts on the list (or past the
  tooltip's end) keeps scrolling the list as tall tooltips come and go under the pointer. With two
  tooltips up, the newest cut short takes the wheel; with a pop-up open, none does. Its scrollbar
  only shows there is more (a hover box can't be dragged); the box widens for it (and pads its
  right side for a scrollbar that floats over the text) so its text doesn't rewrap (`Floating` and `useTallWheel` in
  `src/ui/components/PowerTooltip.tsx`; `floatingRoom`, `routeWheel` and `scrollRoom` in
  `src/ui/floating.ts`). The phone's long-press tooltip scrolls by touch.

## Planner API

A web API on the site's own domain (`docs/hosting.md`) for tools, AI tools above all, to open, level,
edit and read builds. It is being built in phases; nothing of it is served yet. Phase 1 is the core
it stands on, in `api/` and run by Node: the planner's own engine, with no copy of a rule.

- **Game data from disk.** `DataFolder` (`api/datafolder.ts`) reads a site's `data/` folder: a
  server's `versions.json` through `checkVersions` (`src/data/versions.ts`, the same checks
  `loadVersions` runs), and a version's data files with its pseudo-pet and power-info extras files,
  as the site loads them. It reads only a server in `SERVERS` (its id in any case, as an address is
  read) and a version its index lists, so no name from outside becomes a path. It keeps the
  versions in use, the least recently used dropped past its limit, and reads an index again when
  its file changes (a published version's files never do). The tests read `public/` through it
  (`tests/helpers/data.ts`).
- **A share code opens as its link does.** `openShareCode` (`api/openbuild.ts`) follows the site's
  load flow (`load` in `src/state/store.ts`): the server the caller names (required, as a link's
  address names it), `decodeShare`, `shareServer` (a code made on another server's data is refused,
  in words about the request's server rather than a link's address: `api/problems.ts`),
  the code's own game version through `resolveVersion` (the site's note when it has gone), then
  `checkBuild` against that version. The recorded corpus opens through it as the builds each release
  held (`tests/openbuild.test.ts`).
- **A code with no picks opens.** The site refuses a link with no power picked yet; the API accepts
  it, since a new build is that until its first step and the API levels it step by step from a code
  alone. `checkBuild` refuses it only for having no picks, after every other check, so it is checked
  again as if stopped at level 1, which keeps all `checkBuild` keeps, and the stop is taken off.
- **The next step from a build alone.** `continueTarget` (`src/engine/levelup.ts`) finds where
  leveling or a respec goes on, as Continue Leveling does, with no store.
- **Node only.** Its type check (`tsconfig.api.json`) has the browser's types, which the site code
  it imports needs, so ESLint refuses the browser's own objects (`location`, `window`, storage) in
  `api/`. Site code that reads them (`shareLink`) can't be called from it.
- **Not a release yet.** Until a pull request first serves it, `api/` and `tsconfig.api.json` are
  not what the site is built from (`affectsSite`, `docs/releases.md`).

## Golden numbers

`tests/goldennumbers.test.ts` holds the engine to the figures on record: a change to any number
the screens show (a total, a set bonus, an enhancement's strength, a line of power info, a pet's
card) fails in `npm test`, whichever engine file it came from. Each server's default game version
has a folder, `tests/fixtures/golden/<server>/<version>/`:

- `builds.json`: the builds, made once and kept as share links. A run opens each as a link opens
  (`decodeShare`, `checkBuild`); none is leveled again. They are:
  - the forum builds (`tests/fixtures/builds/`), on the default version of a server Mids has a
    database for (the others have no Mids map to import them with);
  - the links on record (`tests/helpers/links.ts`, which `tests/invariants.test.ts` also opens: a
    build stopped at 30, a Respec build, a Praetorian, a Kheldian, an Arachnos branch), in the
    folder of the version they were made on;
  - the sweep (`sweepBuilds` in `tests/helpers/goldenbuilds.ts`). For every archetype: a build of
    each starting power set, paired in turn (a pair the server forbids takes the next secondary
    that fits), and further builds that take two pool sets, an epic pool and the archetype's
    branch sets before anything else, until each such set has come first once. Each is leveled to
    50 by the first choice on every screen (`walkTo50`) and slotted by a fixed rule
    (`slotEverything`: six pieces of a set or three each of two, crafted and attuned, with
    boosters; one power in five on common IOs and origin enhancements at relative levels; one
    click in three switched on).
- `full/`: for the forum builds, the links on record and each archetype's first build, every
  figure, a line each (`buildRecord`: the rule issues; the totals in combat, and what differs out
  of combat, at the build's last level and again as a level 30 exemplar; the damage boosts; each
  power's slots, enhancement strength and power info; the pets' cards). A change reads as a diff:
  each line is a path and the value there.
- `digests.json`: a digest of the same record, less the rule issues, for every other build. The
  rule issues take most of a record's time and are rules, not figures: `tests/invariants.test.ts`
  holds those.
- `powerinfo.json`: a digest of every power's unenhanced power info at levels 50 and 10, for every
  archetype that can own it.
- `unslotted.json`: the enhancement sets no recorded build holds a piece of, so that gap is in
  sight and a change to it shows.

Figures are kept to 9 significant digits, game objects are written by their internal names, and
power info text keeps its colors (`tests/helpers/golden.ts`). The order of a list is part of what
is recorded, as it is part of what a screen shows.

The test also fails when a build that is called for is not on record (a new forum fixture, a
sweep build), when a forum build on record has no fixture left, and when a folder under
`tests/fixtures/golden/` is no server or no listed game version.

- **A change that is meant** (a rule ported, a figure corrected) writes the numbers again in the
  same pull request, where the diff shows what moved:
  `npx vitest run --config tests/goldenwrite.config.ts`. A change that should move no figure (a
  refactor) leaves the folder as it is. The files are never edited by hand.
- **A new game version** needs its folder once it is the default: the same run makes its builds
  and writes its numbers, and `npm test` fails until it has (`docs/pipeline.md`). The run never
  replaces a recorded build, works everything out before it touches a file, and writes every
  folder there is. An older version's folder stays and goes on being checked.
- **A version's optional files.** The numbers are worked out with a version's pets, info and real
  pets files as the site has them. Adding one of those files to a published version (which
  `AGENTS.md` allows) moves the figures they feed, so the numbers are written again with it.
- **A forum fixture renamed or removed** leaves its build on record: take it out of `builds.json`
  and delete its file in `full/` by hand, then write the numbers again.
- **Behind a digest.** A failed digest names the build or power, not the figure. Set
  `HCP_GOLDEN_DUMP` to a folder outside the repository (one inside it is refused) and run the test
  on two checkouts (main and the branch): every record is written there in full, to compare.

What they do not hold: the set finder's ranking (its own tests; it reads the build research's
statistics, which change with every research run), the level-up rules (`tests/invariants.test.ts`
walks every power set), the colors and sizes the screens add themselves, and versions that were
never a default while the golden numbers existed.

## Recorded corpus

`tests/recordedcorpus.test.ts` holds the planner to what its releases wrote: a link, a build kept
in the browser or a Mids export made by any release must open today as the build it was then
(`AGENTS.md`, "links never break"). `tests/fixtures/corpus/` keeps, per game version and build,
with the release tags that wrote each:

- `links.json`: the share link, and a digest of the build that release itself opened it as (a
  link cannot hold everything a build can, so the release's own reading is the measure);
- `stored.json`: the build as the release held it, which is what it kept in the browser (the
  tab's build and the saved builds are that JSON), for the builds recorded in full;
- `mids.json`: its Mids exports, the legacy code and for some builds the `.mbd` file, with a
  digest of the build each opened as on main when it was recorded. Mids export is best effort and
  its reader has been corrected since those releases, so main is the measure there.

The builds are the golden numbers' builds of each server's default version (every one for the
links; the forum builds, the links on record and each archetype's first build in full), a build
per archetype on an older version, leveled by each release's own walk, and special cases: a pet
switched in the pet pane, and an origin enhancement at a relative level a link cannot hold.

The test opens every link and checks the build against the digest; opens every stored build and
checks that it comes out as it went in; has today's writer write the link of each stored build,
and of the build each newest link opens, and checks it against what the newest release wrote (the
format only grows by optional fields at its end); and opens every Mids export.

Each entry was written by that release's own code. `node tests/corpus/record.mjs <tag>...` checks
each tag out into a folder of its own under `.claude/worktrees/` (taken away again afterwards),
runs `tests/corpus/recordrelease.ts` there as a test file of that checkout, and has this checkout
take the records in (`tests/corpuswrite.config.ts`). A release whose dependencies differ from this
checkout's is refused, and a release that had to repair one of the builds fails the run. A
release that wrote what an earlier one wrote only joins its tag list, so the files grow by what
changed. Nothing in them is edited or taken out: a link that stops opening as recorded is the bug.
What the first four releases showed: every one wrote the same link for the same build, except
that v1.0.0 wrote a relative level below -8 another way than later ones did, and the planner
still opens each as its own release did.

## Local build check

`tests/localbuilds.check.ts` runs a thousand real builds through the planner, to see whether a
change alters what it makes of any of them. The builds come from the folder of community builds
the build research reads (`HCP_BUILD_CORPUS`, `docs/pipeline.md`), which only the owner's machine
has, so `npm test` and CI never run it. It takes the first thousand in the order of their texts'
digests (`CHECKED_BUILDS`; builds for another server's database are passed over), so main and a
branch look at the same builds, and a run takes a third of the time every build took:

- on `main`: `npx vitest run --config tests/localbuildsbaseline.config.ts` writes the baseline;
- on the branch: `npx vitest run --config tests/localbuilds.config.ts` compares with it and fails
  on any difference.

For each build it records, as digests: the build as imported and checked on the default server's
default version, the share link written for it, the build that link opens as, every figure the
screens show of it (the golden numbers' record), and what the import and the check had to say. A
build that does not open is recorded as that, with the kind of failure. A build is known by the
digest of its own text, and the baseline (`.localbuilds/`, ignored by git) holds digests only: no
file name, no build name, no path.

A difference names the part that differs (the build, its link, its figures) and the builds, by
digest. To see the figures behind one, set `HCP_LOCALBUILDS_DUMP` to a folder outside the
repository on both checkouts (`HCP_LOCALBUILDS_IDS` picks the builds; none: those that differ) and
compare the files. What counts as a difference is tested in `tests/localbuilds.test.ts`
(`localChanges`).

## Screenshot check

`e2e/screens/screens.spec.ts` takes pictures of the planner's screens on the desktop and the phone
layout and compares them, pixel for pixel, with pictures taken before a change. It is the net
under a change that must move nothing on screen (a refactor of the screens); the other tests look
at builds and numbers.

- on `main`: `npx playwright test --config e2e/screens.config.ts --update-snapshots` throws the
  old pictures away and takes them all again;
- on the branch: `npx playwright test --config e2e/screens.config.ts` compares, and a picture that
  differs fails with the two pictures and their difference in `test-results/`.

Leave the checkout's files alone while either runs: the dev server reloads the page when one
changes, and a walk whose page loads a second time stops with that message.

Only the first command writes a picture. The comparison never does (a picture it has none of
fails, and stays missing), so the pictures are taken whole, never one walk at a time: a comparison
that wrote what it missed would pass the next time against the branch's own picture.

Beside the pictures, `.screens/taken.json` notes what they are of (`e2e/screens/taken.ts`): main's
commit, whether the planner pictured was main's (its `src/`, `public/` and `index.html` matched
main's), and the browser's version. The comparison says what its pictures are of before its walks,
says when main has moved since, and refuses to run without the note or with another Chrome version
than the one that drew the pictures, which draws a little differently. Take the pictures again
after Chrome has updated itself, and after a change to Windows' display scale or font smoothing
(nothing here can see those).

The pictures are kept in `.screens/`, which git ignores: they only mean something beside pictures
taken on the same machine (fonts and the browser draw a little differently on another), so
`npm run e2e` and CI never run this spec. It has a config of its own (`e2e/screens.config.ts`: the
page's animations held still, one worker, drawn without the graphics card and in the device's own
pixels).

The comparison has no tolerance: a picture passes when no pixel differs. That takes two things
the walks do before every picture. The browser does not draw a screen the same to the last pixel
every time it loads (the round edges of frames and scaled pictures come out a few steps of a colour
different, in a few dozen pixels), so the page is made to draw itself again, its window a little
larger and then put back: drawn that way a screen is the same to the last bit every time. And a
picture waits until nothing scrolls any more (a phone's row of tabs glides to the tab just
pressed). Three full runs against pictures taken just before had not one pixel off.

A picture that differs is looked at once more a second later, and only that look counts: once in
some hundreds of pictures the browser was caught before a screen was fully drawn, where a change
to the screens differs both times. A walk goes on after a picture that differs and fails at its
end, so one run names every picture that does.

What that lets through: only the pixels the comparison itself takes for a smoothed edge and leaves
out (nothing here can change that). A button one pixel wider, a frame one pixel off, or a text or
a fill one step off its colour fails the walks that show it.

What it walks, with builds opened from the golden numbers' links:

- the server list;
- with a villain, a hero and a Praetorian build (each skin): the overview (every tab on a phone), a
  power's tooltip (desktop), the enhancement picker, the phone's menu and level log, the set
  finder, a power reopened from the overview, and a level's slot screen reopened from the overview,
  with the totals pane at its side and its info box (desktop);
- with the villain build: New Build (every tab on a phone), its "start a new build?" question, the
  saved builds and import menu, the Support box, the Origin / Alignment pop-out (desktop; a phone has
  the same panel in its menu), the set finder with a swap kept and its shopping list, the first
  power and slot screens of a leveling build, and the first power and the slot screens of a
  respec;
- in a respec of the villain build: Choose a Pool Power Set and Choose an Epic Power Set (with the
  patron pools), at the first pick that offers each, before and after a set is chosen;
- with a Mastermind: the totals' Pets and Minions and a pet's pane;
- with a Thunderspy build: the overview, the enhancement picker and a power reopened.

A screen that scrolls is pictured a screenful at a time, to its end. A screen it does not walk is
not covered (the patch notes, an import's messages, the turn-your-phone prompt, Thunderspy's
level-up screens): add a step there before changing that screen.

## Browser tests

- Browser tests (`e2e/`, `npm run e2e`) import forum builds from `tests/fixtures/builds/` (sources
  in its README), recreate them through the screens (desktop clicks, phone taps) and compare the
  result with the import:
  - `recreate.spec.ts`: each level-50 build as a Respec;
  - `leveling.spec.ts`: a leveling build (`.mbd` file) walked through the level-up wizard from 1
    to 50, slot levels compared too;
  - `boosted.spec.ts`: a build with its sets boosted, attuned, or boosted then attuned at random.
    It prints its seed; `HCP_E2E_SEED=<seed>` repeats a run.

  `respeconly.spec.ts` drives New Build itself: an Arachnos archetype picked with Leveling ticked
  switches to Respec and says why, and Finish starts a Respec to 24 at least.
  `tooltipwheel.spec.ts` (desktop only) hovers a tall Advanced tooltip (Hail of Bullets) and turns
  the wheel: the gesture stays on it to its end, a turn after a rest goes to the screen, and Page
  Up / Page Down scroll it.
  `phonepicker.spec.ts` (phone only) long presses a slotted power (its info shows the slotted
  bonuses), then in the enhancement picker reaches the last category in the scrolling row, long presses a
  set's name (its bonuses close without closing the picker) and a piece (ticks Select several).
  `finder.spec.ts` opens the set finder on an imported build: "< Select powers to use >" leaves an
  overview where only the power bars (and the phone's tabs) answer, a bar picks its power and
  Done brings the pane back kept to it; on the desktop, Ctrl+C over a slot puts that
  enhancement's recipe and salvage on the clipboard.
  `combat.spec.ts` opens a link and turns on the totals' Out of Combat switch: the totals change,
  the link and the saved build don't, and a reload opens with it off.
  `patron.spec.ts` respecs a build to its first epic pick and chooses a Patron Power Pool, as a
  hero and as a villain: the note says how the pools are unlocked (a hero's adds the change of
  alignment), links the wiki, comes up once each time the screen opens, and the pool's power is
  then taken as any other. The shared driver presses OK on that note wherever a walk meets it.
  `setfinder.spec.ts` uses the set finder on an imported build: a budget search (ticking Budget
  unticks and turns off the other set options but keeps Seasonal; the recipes must download, and
  swaps must be listed), then a search for one priority without it, the first swap looked at and
  kept, the shopping list (a set marked owned; auction house lines on the desktop only; the
  recipes must have loaded), "Open as new build" in a new tab, "Apply to this build", then the
  stored list cleared. The build must hold the pieces the row named, at the levels and in the
  slots it named. On the phone, long presses are real touches (`hold`, through the browser's own
  touch input): on the row it must name the pieces and select nothing, on a tick box show its
  hint and tick nothing, on the shopping bar and a ring show theirs and mark nothing; a finger
  that slides shows no tooltip. Anything the page's Content-Security-Policy refused, in either
  tab, fails the test (only a built site has the policy: `npm run e2e:built`). On the desktop the
  keyboard's place must follow a ticked box into the Kept list. A second test holds back the
  pane's code and then refuses it: meanwhile the phone's overview still shows a long press's
  tooltip and the line that says the finder is loading shows, then the notice shows, and the next
  opening works. A third gives the wait up (Escape on the desktop, a tap on the box on the
  phone): the download then fails with no notice, and the next opening works. A fourth opens a
  Thunderspy build: no finder button and no row in the phone menu.

  They find elements by `data-testid` (`testId` on `CheckBar`, `SlotRing`, `PhoneTabs`); the shared
  driver is `e2e/player.ts`. Run them after changing the screens, the level-up flow or the set
  finder.
- `npm run e2e:built` (`playwright.built.config.ts`) runs the same tests on a production build
  served by `vite preview`. The dev server has no Content-Security-Policy, serves every module
  as its own file and answers any address, so only this run exercises the policy, the pieces
  downloaded on demand (the set finder's pane) and each server's own page. Run it before a
  deploy that changes the policy, what is downloaded on demand, or where a file is fetched from.
  (The preview server still answers a missing file with the page, where GitHub Pages answers
  404, so that difference is not covered.)

- Every pull request runs them too, as the "Browser tests" check of `ci.yml`, on a Linux runner.
  What differs from a run at home (`CHECK` in `playwright.config.ts`, set by the runner's `CI`,
  and the seed in `ci.yml`):
  - The browser is Playwright's own Chromium, downloaded each run: the build the Playwright
    version in `package-lock.json` names, so it changes only when a pull request changes that
    version. The runner's own Chrome moves with GitHub's image, and could fail a pull request that
    changed nothing. It is an older build than the installed Chrome, so a run at home is still
    what says how the newest Chrome takes a change. The download is tried three times; if it still
    fails (its site is down), the tests run in the runner's own Chrome instead and the run carries
    a warning that names it, so an outage elsewhere never fails a pull request.
  - Four workers, for the runner's four cores; a run at home has four too.
  - `boosted.spec.ts` gets one fixed seed (`HCP_E2E_SEED`), so a pull request never fails on a deal
    that is not its own doing. A local run stays random.
  - A `test.only` left in a spec fails the run (`forbidOnly`), where at home it runs that test alone.
  - No trace is recorded (a whole walk's is some 400 MB). What a failed test left in
    `test-results/` (a picture of the screen and its error note) is kept on the run for 7 days. For
    more, run the test at home, with the seed if it is the random one: a failure there leaves a
    trace (`npx playwright show-trace <trace.zip>`).

  Nothing is tried again: a test that fails now and then shows as one. The check is not among the
  ruleset's required checks until the owner adds it there (`docs/releases.md`).
