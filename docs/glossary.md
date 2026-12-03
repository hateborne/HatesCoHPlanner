# Glossary

One word per concept, in code and in prose. Every rule and row here is the owner's ruling
(November 27 to 29, 2026); a new word, or a change to one, is the owner's to make.

How it is applied:

- **A new name uses the glossary's word** from the day this file is merged, in any pull request,
  even where the code around it still has a retired spelling.
- **Nobody renames an existing name in passing.** A concept family is renamed in a pull request
  for renames alone (rule 8).
- **The TypeScript's families have landed** (December 1, 2026), but for what the list below
  names. The Python has not: the pipeline's renames wait for its own words (section 11).
- **The counts are the to-do list as it was**, taken on main between November 26 and 29, 2026
  (TypeScript + Python). They are not kept up to date, and are taken out when the Python's
  families have landed too. The retired spellings stay, as the words not to use.

Still in the TypeScript, on purpose, until its file is next restructured or the owner rules:

- `henchmen` for a pet with powers of its own, and `pets` for the pseudo-pets file (`gd.henchmen`,
  `gd.pets`, `HenchmenFile`): the rows of section 7 swap what `pets` means, so the swap is made in
  one pull request with the pipeline's half, never in part.
- One-letter names that belong to no concept (`i`, `k`, `x`, `a`, `b`), and a `v`, `n`, `s`, `p` or
  `r` that holds something no row names: each is renamed when its file is next restructured.
- Bare `name` where it holds a full name, and `set:` inside a test id (`set:<id>`,
  `pickerset:<id>`).
- A longer name with `Set` inside that says which set by what it is beside (`setById`,
  `SetOption`, `setsOfPower`, `SetFinder`): only bare `set`, `powerset`, `boostset` and
  `setBonus` are retired.

How to read a row:

- **Code word**: the only spelling identifiers use for the concept (`level`, `levels`, `ioLevel`
  are all the word `level`). Python uses the same words in snake_case (`power_set`, `boost_set`).
- **Prose**: the word comments, docs, commit messages and on-screen text use.
- **Retired**: spellings in the code that go, with how many declarations carried them when they
  were counted (TypeScript + Python). A count marked "about" is where one spelling carries two
  meanings and they were split by reading the names, not by the compiler. "None: as today" marks a
  row that renames nothing.
- **Stored**: names that keep their spelling for good, because saved builds, share links or the
  published data files hold them. They are exceptions, never models for new names.

## 1. Rules

1. **Full words.** `level`, never `lvl`. The only short forms are the ones in section 2.
2. **Two words are written as two**: the first in lower case, each later word
   capitalised (`boostSet`, `powerSet`, `classKey`); a type capitalises the first too (`BoostSet`,
   `PowerSet`). One pattern across everything.
3. **One-letter names** live only as the parameter of a callback written on one line, or as a
   loop's own variable. Anything longer-lived takes the glossary word. The one-letter short forms
   of section 2 (`x`, `y`, `w`, `h`) are words and are not under this rule.
   Counted: 5,084 one-letter declarations in TypeScript; 2,965 are inside the rule and stay; 2,119
   go (src 1,397, tests 637, e2e 40, scripts 23, research 22). The largest: `b` 429, `s` 154,
   `e` 141, `p` 140, `r` 132, `i` 124.
4. **A bare concept word names the thing itself; its id is `<word>Id`.** `power` is a `Power`,
   `powerId` its number; `version` and `versionId`, `server` and `serverId`, `boost` and
   `boostId`, `at` and `atId`. Counted: `boost` is a `Power` 49 times and a number 12 times;
   `server` is a `GameServer` 22 times and a string 26 times.
5. **Plurals** are the word's English plural (`powerSets`, `enhs`, `entries`, `boxes`), and a
   count is `<word>Count`.
6. **Stored names keep their spelling** and are listed in section 8.
7. **Verbs are not nouns.** `setLevel` (a setter) and JavaScript's `Set` are not the retired noun
   `set`. The rule on `set` is about naming a power set or a boost set.
8. **Renames** are done with the compiler's rename, one concept family per pull request, with a
   check that no new name collides with one in scope. The same pull request also:
   - renames what the compiler does not follow: the test ids, CSS classes and page attributes that
     hold the word (`pet-pane`, `tip:bonus`, `.phone-toast`, `data-popup`), found by search and
     written with the glossary's words (`pet-panel`, `tooltip:bonus`, `.phone-notice`). Never a
     stored string (section 8);
   - updates AGENTS.md, CLAUDE.md and the docs where they use a retired name;
   - writes the golden files again where an engine field name they hold has changed, and proves
     that no figure moved, in two ways. The full files: main's files, with the same keys renamed
     by a script, are byte for byte the files written again. The digest files and the local build
     check hash the names, so for those the branch is run with the renamed fields spelled as main
     spells them (a change made for the run and never committed): the golden test passes on
     main's files untouched, and no local build differs.
9. **No name of ours is a name the language or its platform owns.** No glossary word, no type of
   ours and no variable or function of ours takes a name that JavaScript, TypeScript, the browser,
   Node or Python gives a meaning of its own (a function, a type, an object), or the name of a
   Python standard module: not `open`, `stop`, `close`, `Pick`, `Screen`, `screen`, `origin`,
   `frames`, `module`, `enum`, `warnings`. A word that is a usual function in most languages goes
   the same way, though no name in scope is hit (`stat`, `head`, `mod`).
   - The page's plain properties that section 12 lists (`name`, `top`) stay allowed as names. The
     list is the owner's: `origin`, `screen` and `frames` are not on it.
   - Where a word of section 2 is Python's own (`id`, `min`, `max`, `json`, `html`), the Python
     uses it only inside a longer name (`power_id`), never bare. The TypeScript uses it freely.
   - The rule is about names in code: a file's name is never in scope, so `escape.ts` keeps its
     name.
   - A source-rule test is to hold the rule, reading the compiler's own list of global names and
     Python's own lists (@TODO: it comes with the source-rule tests). Section 12 lists what the
     check found.

## 2. Short forms

The list is complete: nothing else is shortened.

| Short form | Stands for | Declarations counted | Note |
|---|---|---|---|
| `gd` | the game data (`GameData`) | 474 | `d` for it (14) goes; a helper that takes any server's game data beside the file's own `gd` names it `serverGd` |
| `ctx` | an evaluation context (`EvalContext`) | 56 | a canvas's 2D context (6) becomes `canvas2d` |
| `id` | an id | 208 | |
| `at` | the archetype (`Archetype`) | 313 bare | also a string 24, a number 22, a rectangle or point 18: those take other words: `atId` for an archetype's id, `classKey` for its internal name, `anchor` for the rectangle a tooltip keeps clear of; an index, a time or an address says what it is (`codeStart`, `clickedAt`, `address`) |
| `min`, `max` | minimum, maximum | 153 | |
| `x`, `y`, `w`, `h` | position and size | 377, 178, 163, 141 | `wd` (16) and `ht` (4) go; `width` and `height` stay where CSS names them. Where `w` or `h` is taken, the name says whose (`frameW`, `drawnH`, `partW`). A part's are spelled with the part (`innerX`, `tabW`, `listH`, `detailX`): no `ix`, `twd`, `lh`, `dx` for them |
| `dx`, `dy`, `cx`, `cy` | an offset, a centre | 37 | `barCX` becomes `barCx`, `headCX` `headingCx` |
| `rect` | a rectangle as numbers, the browser's word (`DOMRect`) | `Rect`, `StageRect` | |
| `attrib` | an attribute, as the game writes it (`AttribMod`) | 41 | `attr` (15 + 6 in Python) goes |
| `enh` | a slotted enhancement (`SlottedEnh`; section 3) | not counted | never an enhancement as the data defines it, which is a `boost`; a value with enhancements in is `enhanced` (`enhancedRecharge`, not `enhRech`) |
| `args` | a function's arguments | about 10 | the full word `arguments` is JavaScript's own |
| `info` | the power info, as the game names its window | 75 | |
| `mez` | a control effect (hold, stun, sleep, ...), as the game and its players name it | 7 | `MEZ`, `MEZ_NAMES`, `mezKeys` |

**Acronyms are words**, not short forms: `hp`, `ppm`, `pvp`, `pve`, `aoe`, `url`, `json`, `html`,
`css`, `rgb`, `px`, `ms`, `ui`, `db`, `mbd` (the Mids file type).

**Words a library owns** stay as the library spells them where they are its own: React's `ref`,
`props`, `key`, `className`; the DOM's `src`, `zIndex` and the other style names; Playwright's
`page`.

**The client's own prefixes** stay in the power info's lines, which are ported from the client's
source statement by statement: `f` (a number) and `pch` (a text), as in `fMagnitude`, `fDuration`,
`pchMagnitude`, `pchTail`. Nowhere else.

**Type names spell the word out**: `gd: GameData`, `ctx: EvalContext`,
`at: Archetype`. So `LevelCtx` becomes `LevelContext`, `StageCtx` becomes `StageContext`.

Everything else in full. The short forms in the code that go:

| Retired | Becomes | Declarations (TS / Python) |
|---|---|---|
| `lvl`, `lv`, `lev`, `lvls` | `level`, `levels` | 40 / 12 |
| `desc` | `description`; `descending` where it is a sort order | 44 / 0 |
| `idx` | `index` | 13 / 18 |
| `dmg` | `damage` | 23 / 0 |
| `rech` | `recharge` | 38 / 0 |
| the set finder's strings `'out'`, `'acc'`, `'rech'`, `'end'`, `'ctrl'` | `'output'`, `'accuracy'`, `'recharge'`, `'endurance'` (an aspect) and `'control'` (a role), in the channels too (`'control.output'`). They are not the stored line keys `'acc'` and `'rech'`, which keep their spelling | 5 / 0 |
| `end` (endurance) | `endurance` (`enduranceMax`, `enduranceUse`, `enduranceDiscount`) | about 60 / 3 (`endLevel` is the other `end` and is stored; an end level, an edge and an ending keep the word `end`) |
| `acc` | `accuracy` | 25 / 0 (the two `acc` that are running sums become `sums`) |
| `def` (defense) | `defense` | about 22 / 0 |
| `Def` (definition: `RecipeDef`, `SalvageDef`, `GoalDef`) | `Definition` | 8 / 6 |
| `res` (resistance) | `resistance` | about 15 / 0 |
| `res` (a result) | `result` | 11 / 8 |
| `regen`, `recov` | `regeneration`, `recovery` | 4 / 0 |
| `rng`, `prot` | `range`, `protection` | 1, 1 / 0 |
| `str` (strength) | `strength` | 14 / 0 |
| `str`, `txt` (a string) | `text`; `String` where the name is about the type (`isString`, `popString`, `optionalString`) | about 15 / 2 |
| `mag`, `dur`, `ch`, `sc` | `magnitude`, `duration`, `chance`, `scale`; a `ch` that is a channel or a character and a `sc` that is a score say so (`channel`, `character`, `score`) | 18, 24, 12, 28 / 0, 0, 1, 0 |
| `req`, `reqs`, `requires` as a noun | `requirement`, `requirements` (`evalRequires` becomes `evalRequirement`); a `req` that is a request is `request` | 16 / 9, and the `requires` names |
| `tbl` | `table` | 18 / 2 |
| `cat` | `category` | 18 / 4 |
| `grp`, `fam` | `group`, `family` | 8, 9 / 0, 1 |
| `bon`, `bn` | `bonus` | 19 / 3 |
| `eff`, `effs`, `fx` | `effect`, `effects`; an `eff` or `fx` that is no effect says what it is (`factor` for an effectiveness, `sparks`, `frameX`) | 61 / 24 |
| `pw`, `pow` | `power` | 13 / 6 |
| `pri`, `sec` | `primary`, `secondary` | 22, about 20 / 2, 1 |
| `sec`, `secs` (time) | `second`, `seconds` (`perSec` becomes `perSecond`) | about 30 / 2 |
| `sec` (a part of a list or a dialog) | `section` | 3 / 0 |
| `cur`, `prev` | `current`, `previous` | 19, 10 / 0, 6 |
| `el` | `element` | 26 / 0 |
| `btn`, `img`, `tex` | `button`, `image`, `texture` | 18, 5, 3 / 0, 10, 5 |
| `col` | `column` | 6 / 0 |
| `dir` | `directory` or `direction`, whichever it is | 38 / 11 |
| `src` (not the DOM's), `dst`, `dest` | `source`, `destination` | about 20 / 33 |
| `pos` | `position` | 0 / 22 |
| `val`, `vals` | `value`, `values` | 10 / 14 |
| `num` | what it numbers (`formatNumber`, `powerNumbers`, `slottedCount`); `Number` where the name is about the type (`isFiniteNumber`, `asNumber`, `popNumber`). Never bare `number`, the language's type word, nor bare `numbers`, `isNumber` or `toNumber`, which libraries own | 12 / 4 |
| `opt`, `opts` | `option`, `options`; `optional` where it is a test for a value that may be missing (`optionalString`) | 14 / 0 |
| `fn`, `cb` | the callback's own verb (`visit`, `makeRequest`, `onAttribMod`), or what it is called for the platform it stands in for (`handler`, `listener`); a `fn` that is no callback says what it holds (`operation`, `redirectSource`) | 13 / 12 |
| `msg`, `err`, `tmp` | `message`, `error`, `temporary` | 3 / 7 |
| `st` | what it is: `store`, `state` (a `TotalsState` variable too: the function `totalsState()` is in scope beside it; a field is `totalsState`), `stack`, `step`, `stage`, `group`, `granted`, `figure`, `boostSet`. A React state pair says whose (`scrollState`, `setScrollState`): `setState` is React's own. The set finder's `st` is `singleTarget` (`singleTargetDamage`) | 40 / 0 |
| `dflt` | `fallback` (`default` is a word the language keeps) | 8 / 0 |
| `def` (the default) | a name that says what it is the default of (`defaultVersion`, `defaultVersionId`), or `fallback` (`fallbackServer`) | 3 / 0 |
| `sel`, `mid`, `bg`, `sz`, `anim` | `selected`, `middle`, `background`, `size`, `animation` | 3, 6, 3, 1, 1 / 0 |
| `calc` | `calculate` (the one name is a function) | 1 / 0 |
| `colour` | `color` in code ("colour" stays in prose); the one name held a style and is `colorStyle` | 1 / 0 |
| `ts` (Thunderspy's game data, in tests) | `thunderspyGd`. A server's short name is never a name: `HC` and `TS` become `HOMECOMING_VERSIONS` and `THUNDERSPY_VERSIONS` | about 60 / 0 |
| `nm` | `name` | 1 / 0 |
| `fmt` | what it formats (`formatValue`) | 1 / 0 |

## 3. Enhancements

| Concept | Code word | Prose | Retired |
|---|---|---|---|
| An enhancement as the game data defines it (a `Power` of type Boost) | `boost` | "enhancement" (or the game's "boost" where the data is the subject) | `piece` and `io` naming one (about 10); `Enh` in a longer name that is about a boost: `EnhKind` became `BoostFamily` (the group of the picker a boost is in; `BoostKind` is the set finder's plain, global or proc), `EnhIcon` `BoostIcon`, `enhList` `boostList` |
| An enhancement placed in a slot, with its level and boosters (`SlottedEnh`) | `enh` | "slotted enhancement" | `pieces` naming `SlottedEnh[]`, `p` and `e` for one (5, 24 and 10 when counted). A longer name about slotted enhancements keeps `Enh` (`EnhContribution`, `enhLines`, `enhRefusal`, `toEnh`); a test's maker of one is `makeEnh`, of an Invention one `makeInventionEnh`; Mids' own record of one is `midsEnh` |
| What a power's enhancements add up to, by attribute (the `post` map of `powerStrength()`, type `PowerStrength`; a `Map` named `enh` before, 9) | `strength` | "enhancement strength" | `enh` for it: `enh` may only mean a `SlottedEnh`. A number with the enhancements in is `enhanced` beside `base` (`BaseAndEnhanced.enhanced`, `enhancedValue`, `healEnhanced`) |
| A member of a boost set ("Numina's Convalescence: Heal") | `boost` | "piece" | `piece`, `pieces` (87 / 6): `SwapPiece` became `SwapBoost`, `ShopPiece` `ShopBoost`, `PieceKind` `BoostKind`, `pieceName` `boostName`, `isPieceGlobal` `isBoostGlobal`. A list of them is `boosts`, of their ids `boostIds`, of their names `boostNames`; how many is `boostCount` (`setPieces`, a number, became `boostSetBoostCount`). The statistics file's own key `pieces` is stored (section 8) |
| A part of a drawn frame (left, middle, right) | `part` | "part" | `piece` for it (4). `part` is also a goal's share in the set finder: both meanings are kept (section 9, the end) |
| The level of a slotted enhancement | `ioLevel` where a variable holds the stored field; `enhLevel` for any other variable that holds it | "enhancement level" | `ioLevelRange` became `enhLevelRange`, `ioLevelsAbove` `enhLevelsAbove`, the research's `ioLevels` `enhLevelCounts` |
| An Invention enhancement | `invention` | "IO", "Invention" | every other `io`, `IO`: `isCraftedIO` became `isCraftedInvention`, `fromIo` `fromInventions`, `ioNames` `inventionNames`. The pipeline's salvage type of the same name says whose (`invention_salvage`) |
| Enhancement boosters (the +1 to +5) | `boosters` | "boosters" | stored (section 8) |
| Attuned, catalysed, superior | `attuned`, `catalyst`, `superior` | the same | none: as today |

## 4. Power sets and bonuses

| Concept | Code word | Prose | Retired |
|---|---|---|---|
| A set of powers | `powerSet`; the type is `PowerSet` | "power set" | `powerset`, `Powerset`, bare `set` for it (18), `s` (52), `pset` (Python, 2) |
| A set of enhancements | `boostSet`; the type is `BoostSet` | "enhancement set" | `boostset`, bare `set` for it (29), `s` (22), `st` (2) |
| A bonus a boost set gives | `boostSetBonus` | "set bonus" | `setBonus`, `bon`, `bn`; `SET_BONUS_MIN_PIECES` became `BOOST_SET_BONUS_MIN_BOOSTS` |
| Primary and secondary power set | `primary`, `secondary` | the same | `pri`, `sec`; the fields are stored (section 8) |
| A power pool, an epic pool, a patron pool | `pool`, `epic`, `patron` | "power pool", "epic pool", "patron pool" | none: as today |

Counted: bare `set` names 67 things, a `BoostSet` 29 times, a `Powerset` 18, a number 6, others 14.
Bare `sets`: `string[]` 10, `Powerset[]` 5, `BoostSet[]` 2, others 12.

## 5. The character and the build

| Concept | Code word | Prose | Retired |
|---|---|---|---|
| A build (`Build`) | `build` | "build" | `b` (375 of its 571 uses), `nb`, and any other one-letter name for it outside rule 3. Where `build` already names another build, the name says which: the changed copy an action returns is `updated`, a checked one `checked`, one read from a link `linked`, an imported one `imported`, the open one beside those `current`, a helper's any-build parameter `given`. A function that makes one is `makeBuild`, never bare `build` |
| An archetype (`Archetype`) | `at` | "archetype" | `a` (24), `archetype` as a variable (21). Its id is `atId` (the stored `Build.at` holds an id and keeps its spelling); a test's own helper that finds one by its name is `atNamed` |
| A class by its internal name (`Class_Blaster`; pets have classes that are no archetype) | `classKey` | "class" | `cls` (35 / 6), and `atName`, or an `at` or `archetype` typed string: an archetype's internal name is a `classKey` wherever it is held. It holds the class's full name (section 7), used as a key. The pets files' stored `cls` keeps its spelling |
| An origin: its id, and its data (`Origin`) | `originId`, `originData` | "origin" | `o` (27), and bare `origin` as a variable (18), which is the browser's `window.origin`; the stored `Build.origin` keeps its spelling. Its name is `originName`, its place in the data's list `originIndex` (`oi` goes) |
| An alignment | `alignment` | the same | `a` (6), and `align` for it (`setupAlign`, `onAlign`, `OriginAlignPane`). `align` stays for a text's alignment (`GameText`'s `align`), the browser's word |
| A level, 0-based as the data has it | `level` | "level" (shown as level + 1) | `lvl`, `lv`, `lev` |
| A power (`Power`) | `power` | "power" | `p` (97), `pw`, `m` (9), `b` (46). Its id is `powerId` (the stored `Pick.power` holds an id and keeps its spelling); an enhancement's `Power` is `boost` (section 3), `boostPower` where `boost` holds its id; a test's own helper that finds one by its name is `powerNamed` |
| A power chosen at a level (`Build.picks`) | `pick` (noun only); the type is `BuildPick` | "pick" | `p` (72); the type's name `Pick`, which is TypeScript's own `Pick<T, K>` |
| The act of choosing | `choose`, `chosen` | "choose" | `pick`, `picked` as verbs (`pickEnhancement`, `isPicked`; about 50). `pickEntry` is a lookup, not a verb: it becomes `entryForPick` |
| A power the build has, picked or granted, with its slots (`BuildEntry`) | `entry` | "entry" | `e` (142), `x` (22). Bare `entry` is a `BuildEntry`; another kind says whose: a pet's row is `petEntry` (`PetEntry`), a Mids map's one `midsEntry`, a power of a Mids build (`MbdPower`) `midsPower` |
| A power the game grants (`GrantedState`, `Build.granted`) | `granted` | "granted power" | `g` (9); stored (section 8). Where the build's whole `granted` record is in scope too, one power's is `grantedState` |
| A slot (`Slot`) | `slot` | "slot" | `s` (116) |
| The rules of one build (`BuildRules`) | `rules` | "the build's rules" | `r` (29) |
| An exemplar level | `exemplar` | "exemplar level" | stored (section 8) |
| A respec | `respec` | "respec" | none: as today |

## 6. Effects and numbers

| Concept | Code word | Prose | Retired |
|---|---|---|---|
| An effect group (`Effect`) | `effect` | "effect" | `e` (29), `eff`, `effs` |
| One attribute change in an effect (the game's AttribMod) | `attribMod`; the type is `AttribMod` | "mod" | `m` (83), `mod`, the type's name `Mod`, and `Mod` inside a longer name (`boostAttribMods`, `findAttribMod`, `AuraAttribMod`, `AttribModLine`, `attribModLines`; only the game's own attribute `GlobalChanceMod` keeps it, as `globalChanceMod`): `mod` is the remainder function or operator in many languages. The stored key `m` keeps its spelling. An imported module named `mod` (2) is named for what it is (`brotliModule`, `storeModule`): `module` is Node's own |
| An attribute | `attrib` | "attribute" | `attr`, `a` (62 as a number) |
| A requirement expression (RPN; the game's `BuyRequires`) | `requirement` | "requirement" | `req`, `reqs`, and `requires` as a noun, which is one letter from Node's `require`: `evalRequires` becomes `evalRequirement`. The stored key `req` keeps its spelling |
| A class's table of values | `table` | "table" | `tbl` |
| Damage, recharge, endurance, accuracy, defense, resistance, strength | the full words | the same | section 2 |
| To-hit | `toHit` | "to-hit" | `tohit` (5) |
| Totals of a build (`Totals`) | `totals` | "totals" | `t` (37). Bare `totals` is the build's; another kind says whose: a pet's is `petTotals`, the set finder's sums per role are `roleSums` |
| One line of the totals (`StatLine`) and its key (`'rech'`, `'def.03'`) | `line`, `lineKey` | "totals line" | `stat` for it: `StatLine` becomes `TotalsLine`, `stat: string` `lineKey`, `StatChoice` `LineChoice`, `StatSection` `LineSection` (its list is `choices`), `statLabel` `lineLabel`. A helper that gives a key's line is `lineOf`; the set finder's worth of one unit of a line is `lineWorth`, `lineLossWorth`. The key strings themselves (`'rech'`, `'acc'`, `'def.03'`, `'tohit'`) are stored (section 8) and keep their spelling |
| A pet's own totals (`petStats`, `StatPet`, `PetStatsInput`) | `totals` | "the pet's totals" | `stats` for it: `petStats` becomes `petTotals`, `PetStatsInput` `PetTotalsInput`, `StatPet` `TotalsPet` |
| A labelled number shown to the player: the power info's top block (`PowerInfo.stats`), one summed number of a boost set's bonuses (`SetBonusStat`) | `figure` | "figure" | `stats` for them: `PowerInfo.stats` becomes `figures`, `SetBonusStat` `BoostSetBonusFigure`, `SetBonusGroup.stats` `figures`. A figure's unit is `'%'`, `'magnitude'` (was `'mag'`) or `'ft'` |
| The set finder's weights of a goal, by line key (`GoalDefinition.stats`) | `lineWeights` | "weights" | `stats` for it |
| The build statistics the research gathers (`FinderStatistics`; one line's record in them is a `FinderStatistic`) | `buildStatistics` | "build statistics" | `stats` for it: `FinderStats` became `FinderStatistics`, `loadFinderStats` `loadFinderStatistics`. Never bare `statistics`, a Python standard module (rule 9). The published `stats.json` and its own key `stats` are stored |
| A count | `count` | "count", "number of" | `n` for a count (81), `nSets`, `nPowers`, `nSlots` (`powerSetCount`, `powerCount`, `slotCount`). A number that is no count says what it is (`offset`, `entryIndex`, `enhLevel`, `hits`); the number in an entry key (`pick:3`, `grant:1234`) is `keyNumber` |
| A value | `value` | "value" | `v` (71 as a number), `val`; a validator's `v: unknown` is `value` too. A number beside its enhanced one is `baseValue` and `enhancedValue` |

`stat` and `stats` go altogether (26 names, 155 declarations): the word reads like the system's own
call. That call stays as its library spells it (`statSync`, `Path.stat()`; 4 uses).

## 7. Names, versions, servers, links

| Concept | Code word | Prose | Retired |
|---|---|---|---|
| A thing's internal name (`Pool.Leaping.Combat_Jumping`, the data's `n`) | `fullName` | "full name", "internal name" | `n` (132 as a string), bare `name` for it |
| A thing's name as players see it (the data's `dn`) | `displayName` | "name" | `dn` as a variable (22) |
| A game version (`GameVersion`) and its id (`i28p4`) | `version`, `versionId` | "game version" | `v` (28); `version` for the id (25) |
| The game patch a version stands for (`patchOf`) | `patch` | "patch" | none: as today |
| A game server (`GameServer`) and its id | `server`, `serverId` | "server" | `s` (30); `server` for the id (26) |
| The text after `#b=` | `shareCode` | "share code" | bare `code` (24), `payload` |
| The whole address that opens a build | `shareLink` | "share link" | bare `link` (11). A test's helper named `shareLink` returns a share code (1): it takes that word |
| A Mids file and what is read from it | `mbd` | ".mbd file" | none: as today |
| MidsReborn, the application | `mids` | "Mids", "MidsReborn" | none: as today |
| The game's own build file | `buildTxt` | "build.txt" | `txt` alone (5); `buildTxt` is the one name where `Txt` stays, as the file's own name. Its types spell the rest out: `BuildTxtEnhancement`, `BuildTxtPower`, `BuildTxtImport` |
| A pet with powers of its own (the `henchmen/` files) | `pet` | "pet" | `henchmen` anywhere but the published folder's name. Mind the folders: the stored `henchmen/` holds pets and the stored `pets/` holds pseudo-pets (section 8). `pipeline/henchmen.py` and its test are named in the pull request checks, so their rename waits for the pipeline's own words (section 11) and takes two pull requests |
| A pseudo-pet (the `pets/` files) | `pseudoPet` | "pseudo-pet" | bare `pseudo` (10 / 1) |

## 8. Stored names (exceptions, never renamed)

- **Saved builds and share links** (`src/engine/build.ts`): `Build.v`, `server`, `dataVersion`,
  `name`, `at`, `origin`, `alignment`, `primary`, `secondary`, `picks`, `granted`, `exemplar`,
  `endLevel`, `respecTo`, `petOn`; `Pick.power`, `level`, `slots`, `on`; `Slot.level`, `enh`;
  `SlottedEnh.boost`, `ioLevel`, `rel`, `boosters`; `GrantedState.slots`, `on`.
  Where they break the rules above: `Build.at`, `primary`, `secondary`, `server` and
  `SlottedEnh.boost` hold ids, not the things; `dataVersion` is a version id; `ioLevel` carries
  the retired `io`. The values are stored too: the alignment's (`Hero`, `Villain`,
  `Praetorian`). What carries these fields straight into a build keeps their names too: the
  options of `newBuild` and of the store's `startBuild` (`at`, `origin`, `alignment`, `primary`,
  `secondary`), and `CharacterTraits`, which a `Build` is read through.
- **The browser's storage**: the `hcp.*` keys (`hcp.petpane.sections` among them) and the
  IndexedDB names, and what is written under them, field names and string values alike:
  - a saved build's record (`SavedBuild.id`, `name`, `at`, `saved`, `build`);
  - the last enhancement placed (`LastEnh.tab`, `set`, `ioLevel`, and the tabs' names);
  - the shopping lists (`v`, `lists`, and what the lists hold);
  - the patch notes kept for a session (`title`, `lines`, `tag`);
  - the remembered sections' ids (`base`, `sets`, `statusres`, ...) and the enhancement picker's
    closed groups (`Sets:Defense Sets`);
  - the tooltip mode's values (`enabled`, `advanced`, `disabled`).
- **Published data files** (`src/data/types.ts`): every key of `AttribMod`, `Effect`, `Power`,
  `Powerset`, `Archetype`, `Origin`, `Core`, `BoostSet`, `BoostSetBonus`, `BoostsFile` and the
  pets, henchmen, info and recipes files (`n`, `dn`, `sh`, `lh`, `eff`, `act`, `req`, `ch`, `m`,
  `tbl`, `sc`, `mag`, `dur`, `rech`, `end`, `acc`, `cat`, `grp`, `bon`, `pri`, `sec`, ...). The
  interfaces' own names are not stored and follow the glossary (`Powerset` becomes `PowerSet`).
  Also:
  - the files' names (`powers.json`, `powersets.json`, `boosts.json`, `core.json`,
    `mids-map.json`, `versions.json`, `latest.json`, `stats.json` among them);
  - the keys of `versions.json` (`default`, `versions`, `id`, `label`, `hash`) and of
    `latest.json` (`dataVersion`);
  - the Mids map's fields (`MidsMap.dbVersion`, `renames`, `powers`, `enh`, `names`,
    `exportNames`);
  - the finder statistics file's keys (`groups`, `n`, `stats`, `needs`, `sets`, `pieces`);
  - the line keys, which that file and the golden files hold as strings (`rech`, `acc`,
    `def.03`, `tohit`, `regen`, `recov`);
  - the kinds in the ids files (`power`, `powerset`, `boostset`, `archetype`, `origin`).
- **Addresses and folders**: `#b=`, `SERVERS` ids and paths, version ids, `pets/`, `henchmen/`,
  `info/`, `recipes/`, `finder/`.
- **File formats of others**: Mids' field names in `.mbd` files, the game's in `build.txt`.

A stored name is a field or a string that leaves the program. The variable or type that holds it
inside the program follows the glossary, unless it is the stored field itself. The compiler's
rename does not tell the two apart where a type's field is what gets written (`LastEnh.set`), so a
family's pull request checks every name on this list by hand.

## 9. The screens

The last column here says how the code names the thing today as well as what goes: "single-spelled"
and "as today" mark a word that is already the only one, and its examples stay.

| Concept | Code word | Prose | Today, and what is retired |
|---|---|---|---|
| The fixed 2000x1125 area everything is drawn on (500 wide on a phone) | `stage` | "the stage" | `stage` (41, a `StageInfo` 35 times), `StageRect`, `toStage`; single-spelled |
| One whole thing the planner shows: setup, a level-up step, the overview, loading, an error | `screen` in compounds (`LoadingScreen`, `screens/`); its id is `screenId` | "screen" | the store's type `View` becomes `ScreenId` and its field `view` becomes `screenId`; never bare `screen` or `Screen`, which the browser owns |
| What a scroll area shows of its content, in the client's word (`doScrollBarEx`'s view height) | `view` | "the part shown" | as today (2); the word is free for it once the store's `view` is `screenId` |
| The desktop layout and the phone layout | `desktop`, `phone` | the same | single-spelled |
| A framed region of a screen | `panel` | "panel" | `pane` (22 names, 29 declarations): `PetPane` becomes `PetPanel`, `FinderPane` `FinderPanel`, `usePetPane` `usePetPanel`, `PANE_W` `PANEL_W` (`OriginAlignPane` took its whole final name, `OriginAlignmentPanel`, with the alignment's family); the stored key `hcp.petpane.sections` keeps its spelling. The skin's colour for a panel (`skin.panel`) becomes `panelColor` |
| A power's bar in a list, as the game draws it (`CheckBar`) | `bar` | "bar" | `bar` (29); `TitleBar`, `MenuBar`, `BottomBar` are bars of the screen and keep the word; a scroll bar is `scrollBar`, and where one goes is a `ScrollBarPlace` |
| A drawn border made of texture parts (`MenuFrame`, `SetFrame`, `FlatFrame`) | `frame` | "frame" | `frame` also counts an animation's steps (3, `BURST_FRAMES`): those become `tick`, as `TICK_MS` and `SLOT_FLASH_TICKS` have it; never bare `frames` (2), which the browser owns: the plural says whose (`menuFrames`). `SetFrame` frames a power set's bars and becomes `PowerSetFrame` |
| A bordered rectangle with content (`SwitchBox`, `CheckBox`, `DescBox`, `PatchNotesBox`) | `box` | "box" | `box` holding only numbers (about 8) becomes `rect`; `DescBox` becomes `DescriptionBox` |
| A rectangle as numbers (`Rect`, `StageRect`) | `rect` | "rectangle" | as today; the DOM's own `DOMRect` stays; a scroll area's view with the page's field names is `ViewRect` |
| An x and a y together (`Point`) | `point` | "point" | the type `Point`; the short form `pt` (30) for a value of it is not ruled on yet |
| A layout's numbers (`PhoneGeom`, `PanelGeom`, `ColumnGeom`) | `geometry` | "geometry", "layout" | `Geom`, `geom` (6) |
| A width and a height together (`StageDims`) | `size` | "size" | `Dims`, `dims` (10) |
| A slot's ring (`SlotRing`), and a pick's | `ring` | "ring" | single-spelled (69) |
| The round level marker (`LevelOrb`) | `orb` | "orb" | single-spelled |
| One item of a list or a table (`ShopRow`, `DiffRow`, `InfoRow`, `PetRow`) | `row` | "row" | single-spelled (103) |
| One line of text or of figures (`TotalsLine`, `SetBonusLine`, the power info's lines) | `line` | "line" | single-spelled (284); a totals line stays a `line` though the screen lists it in rows, and a line of text keeps `line` and `lines` beside it: a typed list says whose (`attribModLines`). By their own words' rows `StatLine` became `TotalsLine` and `SetBonusLine` becomes `BoostSetBonusLine` |
| The line above a group of rows on screen | `heading` | "heading" | `head` for it (`PowerHead` becomes `PowerHeading`, `groupHead` `groupHeading`, `HEAD_PX` `HEADING_PX`) and `header` for it (`poolHeader` becomes `poolHeading`) |
| The start of a file or a text | `header` | "header" | `head` for it (`mbdHead` becomes `mbdHeader`, `mxdHead` `mxdHeader`); bare `head` goes everywhere but git's own `HEAD` |
| The box that follows the pointer (a long press on a phone) | `tooltip` | "tooltip" | `tip` (27 names, 67 declarations): `PickTip` becomes `PickTooltip`, `SlotTip` `SlotTooltip`, `EnhTip` `EnhTooltip`, `PhoneTip` `PhoneTooltip`, `TipMode` `TooltipMode`, the hover state's `tip`, `ringTip`, `setTip` become `tooltip`, `ringTooltip`, `boostSetTooltip` |
| A line of advice inside a tooltip ("Hold Shift ...") | `hint` | "hint" | single-spelled (9) |
| The pet's data the totals show (`PetCard`) | `card` | "pet card" | single-spelled (23) |
| Anything that opens over the screen and closes with Escape | `popup` | "pop-up" | `popupOpen`, `POPUP_LAYER`; `overlay` for it (1, `OVERLAY_BAR`) |
| A pop-up that asks or tells (`ConfirmDialog`, `ServerDialog`, `SupportDialog`) | `dialog` | "dialog" | single-spelled |
| The dimmed area behind a pop-up | `backdrop` | "backdrop" | `Backdrop` (`src/ui/components/Backdrop.tsx`), behind six pop-ups; the confirm dialog, the server list and the patch notes draw their own, as the layer is their container |
| A level things are stacked at (`PetPaneLayer`, `PhoneTipLayer`) | `layer` | "layer" | single-spelled (9) |
| A short message the planner shows and takes away (`notify`) | `notice` | "notice" | `toast` (3): `PhoneToast` becomes `PhoneNotice`, `TOAST_PX` `PHONE_NOTICE_PX`, `TOAST_MAX_W` `PHONE_NOTICE_MAX_W` |
| A short text attached to something (patch notes, a rule's red note, an effect's note) | `note` | "note" | single-spelled (111) |
| A brief highlight (`flashLocked`, `ElectricFlash`) | `flash` | "flash" | single-spelled (30) |
| A tab, a menu, an icon, a label, a title, a glow, a skin | the same words | the same | each single-spelled |
| The power info (the game's "Info" window; the `info/` files) | `info` | "power info" | as today (31 names, 75 declarations) |

**Words with two meanings, both kept.** Each pair is one English word used in two places that
never meet, and the code has both today:

- `size`: a width and a height together (the type `Size` is always the pair), and a single
  measure (an icon's `size: number`, about 37).
- `tick`: an animation's step on the screens (`TICK_MS`), and an effect's tick in the engine
  (`MAX_TICKS`).
- `part`: a part of a drawn frame, and a goal's share in the set finder (`part: number`).

## 10. File names

- Module and test files are lowercase and run together (`importproblem.ts`, `stagelayout.test.ts`);
  component files are PascalCase (`TotalsPanel.tsx`). The Python keeps snake_case, the scripts,
  the docs and the hosting files keep their kebab-case names.
- A file name uses the glossary's words. A file whose name holds a word this glossary changes is
  renamed once, in the pull request of that word's family; the rest had their case fixed first.
- Renamed with their families: `OriginAlign.tsx` is `OriginAlignment.tsx`; `finderStats.ts` is
  `finderstatistics.ts` and `petstats.ts` is `pettotals.ts`; `pieceeffects.test.ts` is
  `boosteffects.test.ts`; `bonusVec.ts` is `bonusvector.ts`; `finderPick.ts` is
  `finderchoose.ts`; `setbonus.ts` is `boostsetbonus.ts` (and its tests
  `boostsetbonus.test.ts`, `boostsetbonuslines.test.ts`); `requires.ts` is `requirement.ts`
  (and `inforequirement.test.ts`); `PickTip.tsx`, `PowerTip.tsx` and `PhoneTip.tsx` are
  `PickTooltip.tsx`, `PowerTooltip.tsx` and `PhoneTooltip.tsx`. `buildtxt.ts` keeps its name.
- Rule 9 does not reach file names: `escape.ts` stays, though JavaScript has
  an old global function `escape`.

## 11. Not in this file yet

The pipeline's own words (`manifest`, `pigg`, `bin`, `overlay` and the rest) are not in this
glossary yet. `overlay` names two things there and `manifest` three, so they get their rows, each
the owner's ruling, before any rename in the pipeline. Until then the Python takes the words above
in snake_case (`power_set`, `attrib_mod`), and its own words stay as they are, under rule 9 like
every other name (`bin` is a Python function: `bin_path`, never bare).

## 12. Names the language or its platform owns (rule 9)

Checked by script on November 29, 2026, in two passes: every code word and new name in this file's
tables (203), then every identifier anywhere in it (535), every name the TypeScript and the Python
declared that day, and every code file's name (243), against the compiler's global scope
(JavaScript, the DOM, Node), TypeScript's keywords, and Python's built-in functions, keywords and
standard modules.

**Words this glossary gave up for it:** `screen` and `Screen` (the browser's; `screenId`,
`ScreenId`), the type `Pick` (TypeScript's; `BuildPick`), `origin` as a variable (the browser's;
`originId`, `originData`), `module` (Node's; an imported module is named for what it is), bare
`frames` (the browser's), bare `number` (the type word). By the same reading, though no name in
scope is hit: `stat`, `head`, `mod` (the remainder function in many languages; `attribMod`) and
`requires` (one letter from Node's `require`; `requirement`).

**In the code, renamed with their families**: a flag named bare `open` (10) says
whose, as `menuOpen`, `finderOpen` and `popupOpen` do already (`notesOpen`, `settingsOpen`,
`sectionOpen`); a function `open`, `close` or `stop` (about 20) takes its object (`openBuild`,
`closePanel`, `stopSearch`); `confirm`, `scroll`, `focus` and `gc` (1 each) the same way.

**In Python**: `id`, `min`, `max` and `bin` are built-in functions there, and `json`,
`html` and `numbers` are standard modules. The pipeline uses these words only inside a longer name
(`power_id`, `min_level`, `bin_path`, `json_text`), never bare (bare `id` 2 times, the others
0). Standard modules' names count under rule 9: the 26 declarations of ours that carry one
are renamed with their families (`enum` 9, `warnings` 9, `chunk` 3, `cmd` 2, `sched`, `io` and
`string` 1 each). `statistics` is a standard module's name too: no name of ours is the bare word (the
build statistics are `buildStatistics`).

**File names** (not under rule 9): `escape.ts` is the one whose name is a global function's.
`export.py`, `info.py`, `context.ts` and `search.ts` share a word with a keyword of the other
language or with a method, which is no overlap.

**Same word, no overlap** (a method of an object, or a different spelling in a language that tells
capitals apart; nothing to do): `at` (`Array.at`), `min` and `max` (`Math.min`), `info`, `table`,
`group`, `error`, `count` (`console.info`), `values`, `entries` (`Object.values`), `size`
(`Map.size`), `anchor` (`String.anchor`); `text`, `element`, `image`, `option`, `animation` beside
the browser's `Text`, `Element`, `Image`, `Option`, `Animation`. No type of ours takes one of those
capitalised names.

**Allowed by rule 9** (plain properties of the page, not functions or types): `name` (226), `top`
(29), `global`, `caches`, `event`, `history`, `self`, `status`, `parent`, `closed`.
