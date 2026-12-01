import type { GameData } from '../../src/data/gamedata.ts';
import { newBuild, type Build } from '../../src/engine/build.ts';
import { sid } from './data.ts';

/**
 * A new build of an archetype with its two power sets, on a server's game data.
 *
 * The build is a Hero on the data's first origin, with every pick empty. Anything a test wants
 * otherwise (a name, a server, an alignment, a pick count) goes in `more`, which is spread last.
 *
 * @param gd The game data the build is made on.
 * @param classKey The archetype's class name ("Class_Blaster"), in any case.
 * @param primary The primary set's internal name.
 * @param secondary The secondary set's internal name.
 * @param more Fields to give newBuild beyond the six above; they win over them.
 * @return The new build.
 */
export function newBuildOf(
  gd: GameData,
  classKey: string,
  primary: string,
  secondary: string,
  more: Partial<Parameters<typeof newBuild>[0]> = {},
): Build {
  return newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: gd.archetypeByName.get(classKey.toLowerCase())!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, primary),
    secondary: sid(gd, secondary),
    pickCount: gd.core.schedule.power.length,
    ...more,
  });
}
