/** The share link the planner writes in its Mids exports' comment, and the build read back from it. */
import type { GameData } from '../../data/gamedata.ts';
import { DEFAULT_SERVER } from '../../data/servers.ts';
import type { Build } from '../../engine/build.ts';
import { checkBuild } from '../../engine/validate.ts';
import { decodeShare } from '../share.ts';
import type { Mbd } from './types.ts';

/** The label before the share link in the comment of the planner's Mids exports. */
const LINK_LABEL = "Hate's CoH Planner build: ";

/**
 * @return The share codes (after '#b=') the planner wrote in a Mids build's comment, at most a
 *   few: only links after its own label, never one a player pasted there.
 */
export function linkCodes(m: Mbd): string[] {
  if (typeof m.Comment !== 'string') return [];
  return [...m.Comment.matchAll(new RegExp(`${LINK_LABEL}[^\\s#]*#b=([A-Za-z0-9_-]+)`, 'g'))]
    .slice(0, 4)
    .map((x) => x[1]!);
}

/**
 * The comment the planner writes in its Mids exports: the build's share link after its label, and
 * the game version alone on the last line, which Mids keeps when it saves the file over the
 * planner's `BuiltWith` (midsMadeOn). Lines end in CR LF: Mids' comment box shows a bare LF as
 * nothing, which would run the version into the link.
 *
 * @param shareLink The build's share link.
 * @param versionId The game version id ("i28p4").
 * @return The comment.
 */
export function linkComment(shareLink: string, versionId: string): string {
  return `${LINK_LABEL}${shareLink}\r\n${versionId}`;
}

/**
 * The build behind the share link in a Mids build's comment, when it is one this version's data
 * can read.
 *
 * The comment is text from outside: a code is only decoded (decodeShare) and checked (checkBuild),
 * never followed, and one made on another game version or server is ignored.
 *
 * @param gd The game version the file is read with.
 * @param m The build file.
 * @return The linked build, or undefined.
 */
export async function linkedBuild(gd: GameData, m: Mbd): Promise<Build | undefined> {
  for (const shareCode of linkCodes(m)) {
    try {
      const build = await decodeShare(shareCode);
      if (build.dataVersion !== gd.core.manifest.dataVersion) continue;
      const checked = checkBuild(gd, gd.serverId !== DEFAULT_SERVER ? { ...build, server: gd.serverId } : build).build;
      if (checked) return checked;
    } catch {
      // a damaged code: the file is read from its Mids fields alone
    }
  }
  return undefined;
}
