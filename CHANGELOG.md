# Changelog

What changed for players in each release of Hate's CoH Planner, newest first. One line per change,
in plain words. The full notes of every release are on the repository's GitHub Releases page.

## Unreleased

### Fixed

- Pressing Finish on the Move Slot screen without placing the slot now asks before the slot and its enhancement are removed; before, they were lost without a word.
- A slot at a level holding more slots than the game grants there, or none (as some imported builds have), can now be moved from the enhancement picker and dragged on the desktop like any other.
- The Move Slot screen no longer draws one ring too many on the power the slot was placed on.

## v1.6.0 - December 18, 2026

### New

- Slots can be moved to another power with their enhancements: on the desktop, drag a slot from the build overview onto a power (the ones that can take it light up), dropping it on a slot to put it in that place or on the power to put it last; on phones and touch screens, use the enhancement picker's new Move Slot button. A power's first slot stays with it. If the new power can't take the enhancement, the planner asks first.

## v1.5.0 - December 5, 2026

### New

- Set Finder, for Homecoming builds: choose what matters to you and it ranks the enhancement sets your build could slot, shows what each swap gains and loses, and makes a shopping list of the recipes and salvage.
- Set Finder has a Budget option: tick it and swaps that need the rarest salvage rank lower, and PvP, purple and archetype sets and attuned pieces are left out, so cheaper sets come first.

### Changed

- Pointing at a line of the totals now lights it up, so its value is easy to follow across the panel.
- A warning triangle now appears at the top left of the totals when a power's recharge or damage reaches its cap; point at it (or tap it on a phone) to see each such power and how far over the cap it is.
- In the totals, a defense that has reached 45% is now marked "(soft cap)", and a power's advanced tooltip says when part of its own recharge enhancement does nothing because the build is at the recharge cap.
- When two set swaps in the set finder are about as good, the one whose set is cheaper to buy or craft now comes first; before, only the set's rarity decided.
- Changing a power from the build overview can no longer take away a power that a later pick needs (such as Evasive Maneuvers without a second Flight power): that choice is greyed out, naming the pick to change first.

### Fixed

- The advanced tooltip now lists the effects of powers that change with the situation, such as Adrenaline Boost, the snipes, the Assassin's strikes and Titan Weapons' attacks, which showed none before; the set finder now counts those powers' damage too, so its suggestions for them may change.
- Dragging from inside the build menu or the enhancement picker and letting go outside it (to select text or move a scroll bar) no longer closes it; a click outside still does.

## v1.4.0 - December 1, 2026

### Changed

- Patron Power Pools now have their own red section on the epic power set screen, and picking one explains that they are unlocked by villain story arcs (and, for heroes and Praetorians, that the character must change alignment to get them).
- The totals now show your character in combat, where powers such as Hide, Stealth, Evasive Maneuvers and the travel powers lose the bonuses a fight stops (stealth that only a mission object's click breaks, like Cloak of Darkness, still counts); turn on the new Out of Combat switch at the top of the totals to see the full bonuses.

### Fixed

- On the desktop build overview, the red note that says why a power is not allowed (for example, a link with two primary powers at level 1) now shows under the power; it was hidden behind the next power.
- Mids exports and imports no longer drop or mix up about 50 powers Mids names differently, epic powers in old Mids codes, Artillery, DOs, or attuned and other pieces Mids lacks (Mids gets the nearest piece it has). Mids files and share codes carry the build's share link in their comment, so the planner reopens them as they were, with your changes made in Mids. Mids export is best effort, and the planner says so.
- Builds posted from the original game's Mids (a Hero Plan with an old Mids code) now import complete when you paste the whole post, including powers the old code alone can't name, such as Unyielding and Afterburner.
- Max Slot/Build Level and the level box now put common invention enhancements (Accuracy, Damage and the like) in at multiples of 5 only (10, 15, 20 and so on), the only levels the game makes them at, and one at any other level is shown in red; set pieces still take any level of their set.
- On villain and Praetorian builds, the power info box on the Add an Enhancement Slot screen and the Sound, Music, Tooltips, Respec and Support buttons now use that side's colours where they were always blue.

## v1.3.0 - November 21, 2026

### New

- The detailed power tooltip (on phones, a power's long-press info) now shows a power's slotted bonuses: the total its enhancements add stands at the right of each number they change, such as Accuracy or Recharge Time.
- Hover over a set's name while placing enhancements (on phones, long press it) to see all of the set's bonuses: the ones the power already earns glow, and the ones the enhancements you have chosen would add glow brighter.
- On phones, the enhancement categories are now one row you can drag sideways, the set names sit in their own box, and the details no longer repeat the enhancement's icon and name, which leaves more room for the lists.
- On phones, a long press on an enhancement turns on Select several and picks it.

### Improved

- The detailed power tooltip no longer has the "Damage Includes" row; the damage still counts your bonuses and the powers you switch on.

## v1.2.0 - November 20, 2026

### New

- The totals have a Pets and Minions section: click a pet to open its own stats and powers, counting your upgrades, summon slotting, pet aura enhancements, Supremacy, your powers that buff pets and the other pets' buffs, with switches for the pets' own powers.
- The detailed power tooltip's damage now counts your damage bonuses and the powers you switch on in the build screen's totals, such as Build Up, Aim and Rage; Fiery Embrace's extra fire damage counts only while it is switched on.
- Advanced Respec, for Respec builds: set the new Respec button to Advanced (or click the ticked Respec bubble on New Build) and each power you click in the respec moves you straight to the next pick.
- Powers can be swapped from the build screen even when they hold enhancements: when a swap would drop enhancements, free slots or break a rule elsewhere in the build, the planner lists what will be dropped and kept and asks first. Inside a respec with Advanced Respec on, it swaps at once and says how many were dropped.
- When a new power can't hold the old one's slots, you place the freed slots right away.
- A power you take later in the build can be swapped into an earlier level, and the planner moves or asks you to choose the power it replaces.
- The enhancement picker and the planner's buttons now match your build's hero, villain or Praetorian colors.
- The build overview's Inherent section shows your archetype's inherent power (Defiance, Fury, Domination and the rest), always counted in the totals.
- Tooltips, the totals switches and the level orbs on the build screen now match your build's hero, villain or Praetorian colors; each level orb shows the power picked there or the slots it adds, and the level on hover.
- The on/off switches on the build screen and in the enhancement picker now use the game's own check boxes for every alignment.
- In a respec, "Current Respec Level" on the slot screen is now readable and sits beside the title instead of over it.
- The enhancement picker's Sets and Special lists fold into groups you can open and close; Special enhancements are grouped as Hydra, Titan, Hamidon, D-Sync, Synthetic Hamidon, Talisman and Other.
- The enhancement picker can put every piece in as high as your build's level allows, and raise them when the build levels further.
- Ctrl+Click (or Select several on phones) picks several enhancements at once and fills the power's empty slots in one go, with their total shown after enhancement diversification.

### Improved

- Sound and music now start switched off, and are only downloaded once you switch them on (the Sound and Music buttons in the bottom bar, or the phone menu).

### Fixed

- A download that gets no answer is asked for again by itself, a page still loading after 10 seconds offers Try again instead of waiting forever, and a download problem is explained in plain words.
- If the planner can't start, for instance right after an update, the page now says to reload it instead of staying blank.
- Build screen columns that fit no longer show a scroll bar.
- Labels on the game-style bars should no longer turn black in some Chrome windows.
- When one server's game data can't be downloaded, your last build on it no longer keeps you from the other servers.
- A share link pasted into the address bar while the planner is still loading opens once it has loaded, and one opened over the enhancement picker closes the picker.
- A /build_save file with far too many lines is refused at once instead of freezing the page.
- Mask Presence and Shinobi no longer add their strike-from-stealth damage bonus to the totals as if it were always on.
- A Stalker's Genetic Corruption no longer lowers your own damage in the totals: its damage debuff is for enemies.
- Clicking the level 1 orb on the build screen now lets you change both level 1 powers, primary then secondary, and a power marked in red can be clicked to change it.
- The Continue button on the server list always shows which server your build is on, even with a long build name.
- A detailed power tooltip no longer keeps the wrong size or place when its extra details finish loading.
- Detailed power info no longer shows 0.00 for effects whose strength is a fixed 1, such as Inner Will's protection and the inherent meters.
- Saving a build under a name already saved in the browser asks whether to replace that build or keep both.
- Right after you save a build, replacing it no longer tells you to save it first.
- On the level-up screens the Totals tab sits lower, so it no longer hides the pool powers' scroll bar.
- On phones, the pool power sets on the build and slot screens no longer leave large gaps between them.
- In a respec, slots placed on the slot screen sit at or after the level their power was taken whenever the respec's levels allow it.
- A respec build's levels reopened from the build screen show the respec's own titles, and level 1 asks for the secondary power first, as the respec does.

## v1.1.0 - November 17, 2026

### New

- Thunderspy is here: a second game server with its own archetypes, power sets and enhancements.
- The planner asks which server you play on, and remembers your choice.
- Detailed power info now counts damage from summoned effects such as Burn and Rain of Fire.
- The planner's version number is shown at the bottom of the page.

### Improved

- Detailed power info reads much closer to the in-game window: damage averages, conditional effects and effect notes.
- New Build greys out power set combinations the game does not allow.
- Arachnos Soldiers and Widows are planned as Respec builds, the way the game handles their branch powers.
- After a few hours away, the planner asks before reopening your last build.
- Saving in the browser now reminds you the build lives only on this device, and suggests bookmarking it.
- Long tooltips can be scrolled.

### Fixed

- Older Mids share codes from forum posts that were refused as damaged now import.
- Builds saved from the game no longer show false warnings on pre-order and outleveled enhancements.

## v1.0.0 - November 13, 2026

- First public release.
