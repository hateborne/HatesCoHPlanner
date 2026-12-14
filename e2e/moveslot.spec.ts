/**
 * Moving a slot to another power, on a forum build. Phones: the enhancement picker's Move Slot
 * (the slot screen opens on the moved power's tab with its slot pulsing in view; Cancel there puts
 * the slot and its enhancement back and opens the picker again;
 * placing the slot and Finish moves the enhancement with it). Desktop: a slot dragged onto a power
 * that glows moves there, and the picker has Move Slot only after a finger's tap. The power's own
 * ring never moves.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Build } from '../src/engine/build.ts';
import { Player } from './player.ts';

const FILE = 'symphony-dark-dominator.txt';

test('phone: Move Slot, Cancel back to the picker, Finish moves the enhancement with the slot', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'phone', 'the phone layout only');
  const me = new Player(page, true);
  await page.goto('./Homecoming/');
  const before = await me.importBuild(readFileSync(join('tests', 'fixtures', 'builds', FILE), 'utf-8'));
  // a pick with two bought slots or more, its first bought ring holding an enhancement
  const third = page.locator('[data-testid^="ring:pick:"][data-testid$=":2"]').first();
  const key = (await third.getAttribute('data-testid'))!.split(':').slice(1, 3).join(':');
  const pickIndex = Number(key.split(':')[1]);
  // the moved power's slots in a build
  const slotsOf = (build: Build) => build.picks[pickIndex]!.slots;
  const was = slotsOf(before);
  expect(was[1]!.enh).toBeDefined();
  const ring = me.id(`ring:${key}:1`);

  // the power's own ring: Move Slot is greyed
  await me.press(me.id(`ring:${key}:0`));
  await expect(me.id('picker:move-slot')).toBeDisabled();
  await me.press(me.id('picker:cancel'));

  // Cancel on the slot screen: the build as it was, and the picker it was moved from
  await me.press(ring);
  await me.press(me.id('picker:move-slot'));
  await expect(me.button('Undo Swap')).toHaveCount(0);
  await me.press(me.button('Cancel'));
  await expect(me.id('picker:move-slot')).toBeVisible();
  expect(slotsOf(await me.build())).toEqual(was);
  await me.press(me.id('picker:cancel'));
  await expect(me.id('picker:move-slot')).toHaveCount(0);

  // placed on the same power again: it goes last, where the game adds a slot; every slot keeps its
  // level, the pieces after it closing up
  await me.press(ring);
  await me.press(me.id('picker:move-slot'));
  // the picked slot stays in its place, pulsing, until it is placed
  await expect(me.id('move-source')).toHaveCount(1);
  await me.press(me.id(`slotbar:${key}`));
  await expect(me.id('move-source')).toHaveCount(0);
  await me.press(me.button('Finish'));
  await expect(me.button('New Build')).toBeVisible();
  const now = slotsOf(await me.build());
  expect(now.map((s) => s.level)).toEqual(was.map((s) => s.level));
  expect(now.map((s) => s.enh)).toEqual([was[0]!, ...was.slice(2), was[1]!].map((s) => s.enh));

  // a slot from the Pools tab: the slot screen opens there, scrolled to show it
  await me.press(me.id('tab:Pools'));
  const pool = page.locator('[data-testid^="ring:"][data-testid$=":1"]').last();
  await me.press(pool);
  await me.press(me.id('picker:move-slot'));
  await expect(me.id('move-source')).toBeInViewport({ ratio: 1 });
  await me.press(me.button('Cancel'));
  await me.press(me.id('picker:cancel'));
});

test('desktop: a slot dragged onto a glowing power moves there', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the desktop only: phones have Move Slot');
  const me = new Player(page, false);
  await page.goto('./Homecoming/');
  await me.importBuild(readFileSync(join('tests', 'fixtures', 'builds', FILE), 'utf-8'));
  const second = page.locator('[data-testid^="ring:pick:"][data-testid$=":1"]').first();
  const key = (await second.getAttribute('data-testid'))!.split(':').slice(1, 3).join(':');
  // the number of rings an entry shows
  const rings = (k: string) => page.locator(`[data-testid^="ring:${k}:"]`).count();

  // a click still opens the picker, with no Move Slot on the desktop
  await second.click();
  await expect(me.id('picker:place')).toBeVisible();
  await expect(me.id('picker:move-slot')).toHaveCount(0);
  await me.press(me.id('picker:cancel'));
  // a finger's tap (a touch screen on the desktop layout) gets Move Slot, as phones do
  // (dispatched: a real click would be a mouse's press again)
  await second.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, button: 0 });
  await second.dispatchEvent('click');
  await expect(me.id('picker:move-slot')).toBeEnabled();
  // its slot screen keeps the picked slot in place, pulsing; Cancel goes back to the picker
  await me.press(me.id('picker:move-slot'));
  await expect(me.id('move-source')).toHaveCount(1);
  await me.press(me.button('Cancel'));
  await expect(me.id('picker:move-slot')).toBeVisible();
  await me.press(me.id('picker:cancel'));

  // Escape mid-drag leaves the slot where it was, and the release on its ring opens no picker
  const from = (await second.boundingBox())!;
  const [fromX, fromY] = [from.x + from.width / 2, from.y + from.height / 2];
  const before = await rings(key);
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(fromX + 40, fromY + 40, { steps: 4 });
  await expect(page.getByTestId('drag-source')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('drag-source')).toHaveCount(0);
  await page.mouse.move(fromX, fromY, { steps: 4 });
  await page.mouse.up();
  await expect(me.id('picker:place')).toHaveCount(0);
  expect(await rings(key)).toBe(before);
  // and the next click opens it as before
  await second.click();
  await expect(me.id('picker:place')).toBeVisible();
  await me.press(me.id('picker:cancel'));

  // pressed and moved: the powers that can take the slot glow
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 40, { steps: 4 });
  const glowing = page.locator('[data-testid^="bar:"][data-glow]');
  await expect(glowing.first()).toBeAttached();
  // the dragged slot's own ring pulses where it is
  await expect(page.getByTestId('drag-source')).toHaveCount(1);
  const target = (await glowing.first().getAttribute('data-testid'))!.slice('bar:'.length);
  expect(target).not.toBe(key);
  const [fromCount, toCount] = [await rings(key), await rings(target)];
  await glowing.first().scrollIntoViewIfNeeded();
  const to = (await glowing.first().boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  // over the power's bar: the marker after its last ring, where the slot goes; no hover box meanwhile
  await expect(page.getByTestId(`drop-marker:${target}:${toCount}`)).toBeVisible();
  await expect(page.locator('[data-testid^="drop-marker:"]')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('[data-testid^="drop-marker:"]')).toHaveCount(0);
  // a power that can't take the enhancement asks first: OK moves the slot without it
  if (await me.present(me.button('OK'), 500)) await me.press(me.button('OK'));
  await expect.poll(() => rings(key)).toBe(fromCount - 1);
  await expect(page.getByTestId('drag-source')).toHaveCount(0);
  expect(await rings(target)).toBe(toCount + 1);
  await expect(me.id('picker:place')).toHaveCount(0);
});
