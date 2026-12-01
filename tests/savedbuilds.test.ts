/**
 * Builds saved in this browser: the name a build is saved under, telling whether the open build is
 * saved as it is (so "Save it first" isn't said right after a save), and failing safe without storage.
 */
import { describe, expect, it } from 'vitest';
import { canonicalJson, isSavedHere, savedName, saveFirstText } from '../src/io/library.ts';
import { loadData } from './helpers/data.ts';
import { newBuildOf } from './helpers/builds.ts';

const gd = loadData();
/**
 * A new named Hero Blaster build (Fire Blast, Fire Manipulation) with no picks, stamped with the data's server.
 *
 * @param name The build's name.
 * @return The build.
 */
const makeBuild = (name: string) =>
  newBuildOf(gd, 'class_blaster', 'Blaster_Ranged.Fire_Blast', 'Blaster_Support.Fire_Manipulation', {
    name,
    server: gd.serverId,
  });

describe('saved builds', () => {
  it('saves a build without a name as "Unnamed build"', () => {
    expect(savedName(makeBuild(''))).toBe('Unnamed build');
    expect(savedName(makeBuild('Nova'))).toBe('Nova');
  });

  it('reads two copies of one build the same whatever order their fields were set in', () => {
    const nova = makeBuild('Nova');
    const reordered = Object.fromEntries(Object.entries(nova).reverse());
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(nova));
    expect(canonicalJson(reordered)).toBe(canonicalJson(nova));
    expect(canonicalJson({ ...nova, name: 'Other' })).not.toBe(canonicalJson(nova));
    // a field left undefined reads as one left out
    expect(canonicalJson({ ...nova, endLevel: undefined })).toBe(canonicalJson(nova));
  });

  it('says a build is not saved, and to save it first, when the storage cannot be read', async () => {
    // no IndexedDB here: the check fails safe, and quickly
    expect(await isSavedHere(makeBuild('Nova'))).toBe(false);
    expect(await saveFirstText(makeBuild('Nova'))).toBe(' Save it first if you want to keep it.');
    expect(await saveFirstText(makeBuild('Nova'), 'Saved builds / Import')).toBe(
      ' Save it first (Saved builds / Import) if you want to keep it.',
    );
  });
});
