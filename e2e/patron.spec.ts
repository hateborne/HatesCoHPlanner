/**
 * The Patron Power Pool note on Choose an Epic Power Set (Homecoming), on the desktop and the phone
 * layout: choosing a Patron pool says how the pools are unlocked, with "Patron Power Pools" linking
 * the wiki's page; a hero is also told to change alignment, a villain is not. It comes up once each
 * time the screen opens, and an epic set that is no Patron pool says nothing. The pool's power is
 * then taken by the shared walker (`Player.choosePower`), which presses OK on the note as a player
 * would: the way every other walk meets it.
 *
 * A forum build is respecced with its own powers up to the first pick that offers the epic sets
 * (level 35); what the note says is the engine's `patronArcNote` (tests/patronpools.test.ts).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Build } from '../src/engine/build.ts';
import { isPatronSet, patronArcNote } from '../src/engine/rules.ts';
import { levelSteps, respecSteps } from '../src/engine/schedule.ts';
import { gd, Player, RESPEC_TO } from './player.ts';

// a level 50 Dominator on the default game version (recreate.spec.ts walks the whole build)
const FILE = 'symphony-dark-dominator.txt';
// what a build that is no villain is told besides
const CHANGE = 'One must change alignment to unlock these permanently.';

for (const alignment of ['Hero', 'Villain'] as const) {
  test(`a ${alignment} choosing a Patron Power Pool is told how they are unlocked`, async ({ page }, info) => {
    const me = new Player(page, info.project.name === 'phone');
    await page.goto('./Homecoming/'); // the site root asks for a server once there is more than one
    const imported = await me.importBuild(
      readFileSync(join(process.cwd(), 'tests', 'fixtures', 'builds', FILE), 'utf-8'),
    );
    const build: Build = { ...imported, alignment };
    await me.newBuild(build, 'respec');

    // the build's own powers, pick by pick, up to the first pick that offers the epic sets
    const way = me.button('Choose from new Epic power set');
    let offered = false;
    walk: for (const step of respecSteps(levelSteps(gd.core), RESPEC_TO)) {
      for (const pickIndex of step.picks) {
        if (me.phone) await me.press(me.id('tab:Pools')); // phones: the way in is on the Pools tab
        offered = await me.present(way, 300);
        if (offered) break walk;
        await me.choosePower(build, build.picks[pickIndex]!.power);
        await me.press(me.button(me.next));
        await expect(me.button(me.next)).toHaveCount(0);
      }
    }
    expect(offered, 'the respec never offered the epic sets').toBe(true);
    await me.press(way);

    // phones: the sets and a set's powers are a tab each
    const toSets = async (): Promise<void> => {
      if (me.phone) await me.press(me.id('tab:1. Epic set'));
    };
    await toSets();
    const sets = page.locator('[data-testid^="set:"]');
    await expect(sets.first()).toBeVisible();
    const offeredSets = (
      await sets.evaluateAll((bars) => bars.map((bar) => Number(bar.getAttribute('data-testid')!.slice('set:'.length))))
    ).map((id) => gd.powerset(id));
    const patron = offeredSets.filter((powerSet) => isPatronSet(gd, powerSet));
    const plain = offeredSets.find((powerSet) => !isPatronSet(gd, powerSet));
    expect(patron.length).toBeGreaterThanOrEqual(2);
    expect(plain).toBeTruthy();
    const ok = me.button('OK');
    const powers = page.locator('[data-testid^="power:"]');

    // an epic set that is no Patron pool: its powers, and no note
    await me.press(me.id(`set:${plain!.id}`));
    await expect(powers.first()).toBeVisible();
    await expect(ok).toHaveCount(0);

    // a Patron pool: the note, as the engine words it for this build, with its link to the wiki
    const note = patronArcNote(gd, build, patron[0]!)!;
    expect(note.text.endsWith(CHANGE)).toBe(alignment === 'Hero');
    await toSets();
    await me.press(me.id(`set:${patron[0]!.id}`));
    const link = page.getByRole('link', { name: note.link.phrase, exact: true });
    await expect(link).toBeVisible();
    await expect(page.getByText('Patron Power Pool', { exact: true }).first()).toBeVisible(); // its title
    await expect(link).toHaveAttribute('href', note.link.href);
    await expect(link).toHaveAttribute('target', '_blank');
    // the rest of the note follows the linked phrase
    await expect(page.getByText(note.text.slice(note.link.phrase.length).trim()).first()).toBeVisible();
    if (alignment === 'Villain') await expect(page.getByText(CHANGE)).toHaveCount(0);
    await me.press(ok);
    await expect(ok).toHaveCount(0);

    // once each time the screen opens: another Patron pool shows its own powers and says nothing more
    const powerId = patron[1]!.p[0]!;
    await toSets();
    await me.press(me.id(`set:${patron[1]!.id}`));
    await expect(me.id(`power:${powerId}`)).toBeVisible();
    await expect(ok).toHaveCount(0);

    // the screen opened anew: the note comes up again
    await me.press(me.button('Back'));
    await expect(sets).toHaveCount(0); // back on Choose a New Power
    if (me.phone) await me.press(me.id('tab:Pools'));
    await me.press(way);
    await toSets();
    await me.press(me.id(`set:${patron[1]!.id}`));
    await expect(link).toBeVisible();
    await me.press(ok);
    await expect(ok).toHaveCount(0);

    // back out once more, then take the pool's first power the way every walk does
    // (Player.choosePower): the walker presses OK on the note as a player would
    await me.press(me.button('Back'));
    await expect(sets).toHaveCount(0);
    await me.choosePower(build, powerId);
    await me.press(me.button(me.next));
    await expect.poll(async () => (await me.build()).picks.some((pick) => pick?.power === powerId)).toBe(true);
  });
}
