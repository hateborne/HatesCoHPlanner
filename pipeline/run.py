"""Run the whole data pipeline: decode -> export -> assets -> validate -> pipeline/report.md.

Usage (from the repo root):
    python -m pipeline.run            # uses the decode cache when the client is unchanged
    python -m pipeline.run --force    # re-decode everything
    python -m pipeline.run --no-assets
    python -m pipeline.run --game-version i28p4 --game-label "Issue 28, Page 4" [--make-default]
    python -m pipeline.run --server thunderspy --frames-from homecoming/i28p4

The game version id names the data folder public/data/<id>/ (public/data/<server>/<id>/ for a
server other than Homecoming); the version's pseudo-pet file goes beside it, in pets/<id>.json
(python -m pipeline.pets writes only that file, for a version already published), and its
power-info extras in info/<id>.json (python -m pipeline.info likewise) and its real pets in
henchmen/<id>.json (python -m pipeline.henchmen likewise). It defaults to
"gameVersion" / "gameLabel" under the server's entry
in pipeline/patch-watch.json. A version id names one server only: the run refuses an id another
server already uses.

Another server (--server thunderspy) reads its own client (config.SERVERS: Thunderspy's
Thunderspy.exe and tspy/bin.pigg), keeps its own ids file (pipeline/ids-<server>.json) and reports
(pipeline/report-<server>.md), writes no Mids map when Mids has no database for it, and never
touches the shared assets: it keeps its own copy of every icon it shows (public/assets/<server>/;
the shared file itself where its art is the same).
Its client has no enhancement frame data, so pass --frames-from homecoming/<version>.

An older client (COH_CLIENT pointing at a copy of an older install) adds an older version beside
the default one. For any version that is not the default, the run writes its report to
pipeline/report-<id>.md (report.md stays the default version's) and only adds icons that
public/assets lacks, never overwriting the default version's assets. Clients from before the
February 10, 2026 update have no enhancement frame data; --frames-from <id> borrows that
version's frames (cosmetic only, recorded as framesFrom in the manifest).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pipeline import config  # noqa: E402
from pipeline.decode import live  # noqa: E402


PATCH_WATCH = config.REPO / "pipeline" / "patch-watch.json"


def default_game_version() -> tuple[str | None, str | None]:
    """@return (gameVersion, gameLabel) from the selected server's patch-watch.json entry (None if absent)."""
    try:
        h = json.loads(PATCH_WATCH.read_text(encoding="utf-8")).get(config.SERVER.id, {})
    except (OSError, ValueError):
        return None, None
    return h.get("gameVersion"), h.get("gameLabel")


def current_default() -> str | None:
    """@return The default version id in the server's versions.json (None if absent or unreadable)."""
    try:
        return (config.version_index(config.SERVER.id) or {}).get("default") or None
    except ValueError:
        return None


def version_owner(version: str) -> str | None:
    """@return The other server whose versions.json lists this version id, or None.

    A share code names its game version and not its server, so the app tells a code pasted on the
    wrong server by its version: every version id must belong to one server only.
    """
    for sid in config.SERVERS:
        if sid == config.SERVER.id:
            continue
        try:
            idx = config.version_index(sid) or {}
        except ValueError:
            continue
        if any(isinstance(v, dict) and v.get("id") == version for v in idx.get("versions") or []):
            return sid
    return None


def render_failure(data, reason: str) -> str:
    """Report for a run that aborted before writing anything."""
    L = [
        "# Pipeline report -- FAILED\n",
        f"**{reason}**\n",
        f"Nothing under public/ was written and pipeline/{config.IDS_FILE.name} was not touched.\n",
        "## Decode health\n",
        "| Bin | Records | Clean | Partial |\n|---|---|---|---|",
    ]
    for k, v in data.health.items():
        L.append(f"| {k} | {v['records']} | {v['clean']} | {v['partial']} |")
    for k, v in data.health.items():
        for ex in v.get("partial_examples") or []:
            L.append(f"\n- {k}: {str(ex)[:160]}")
    return "\n".join(L) + "\n"


def render_report(data, exp, assets, val, warnings=()) -> str:
    """Markdown summary of a pipeline run."""
    L = []
    m = exp["manifest"]
    title = m["dataVersion"] if config.SERVER.shared_assets else f"{config.SERVER.id} {m['dataVersion']}"
    L.append(f"# Pipeline report -- data {title}\n")
    L.append(f"Generated {m['generated']} (UTC).\n")
    if warnings:
        L.append("## Warnings\n")
        L.extend(f"- {w}" for w in warnings)
        L.append("")
    L.append("## Decode health\n")
    L.append("| Bin | Records | Clean | Partial |\n|---|---|---|---|")
    total_partial = 0
    for k, v in data.health.items():
        L.append(f"| {k} | {v['records']} | {v['clean']} | {v['partial']} |")
        total_partial += v["partial"]
    L.append(f"\n**Gate: {'PASS' if total_partial == 0 else 'FAIL'}** ({total_partial} partial records).\n")
    L.append("## Export\n")
    L.append("| Item | Count |\n|---|---|")
    for k, v in m["counts"].items():
        L.append(f"| {k} | {v} |")
    L.append("\n| File | Bytes |\n|---|---|")
    for k, v in exp["sizes"].items():
        L.append(f"| {k}.json | {v} |")
    rep = exp["report"]
    L.append(
        f"\nPvP-only effects dropped: {rep['pvp_effects_dropped']}. "
        f"Unresolved references: {sum(rep['unresolved_refs'].values())}. "
        f"New IDs: {exp['ids_added']}.\n"
    )
    if rep["missing_text"].get("written as text"):
        L.append(
            f"Names and descriptions written into the data as text rather than as message keys "
            f"(shown as written, as the client does): {rep['missing_text']['written as text']}.\n"
        )
    pt = exp.get("pets")
    if pt:
        skipped = "; ".join(f"{k}: {v}" for k, v in pt["skipped"].items()) or "none"
        L.append("## Pseudo-pets\n")
        L.append(
            f"{pt['creators']} powers create {pt['pets']} pseudo-pets whose damage the power info "
            f"totals ({pt['pet_powers']} pet powers, {pt['powers'] - pt['pet_powers']} more powers carried for "
            f"what powers execute, {pt['classes']} classes' tables, {pt['bytes']} bytes in "
            f"pets/{m['dataVersion']}.json). Powers whose PvP-only groups execute powers the damage total "
            f"counts: {pt['exec']}. EntCreate mods left out: {skipped}.\n"
        )
    hm = exp.get("henchmen")
    if hm:
        skipped = "; ".join(f"{k}: {v}" for k, v in hm["skipped"].items()) or "none"
        L.append("## Real pets\n")
        L.append(
            f"{hm['creators']} powers make {hm['pets']} kinds of real pets for the Pets and Minions cards "
            f"({hm['powers']} pet powers, {hm['pseudo']} of them making pseudo-pets, {hm['classes']} "
            f"classes, {hm['bytes']} bytes in henchmen/{m['dataVersion']}.json). EntCreate mods left "
            f"out: {skipped}.\n"
        )
    rc = exp.get("recipes")
    if rc:
        L.append("## Recipes\n")
        L.append(
            f"{rc['recipes']} dropped recipes make {rc['enhancements']} set enhancements from {rc['salvage']} "
            f"invention salvage items ({rc['bytes']} bytes in recipes/{m['dataVersion']}.json, which the "
            f"set finder's shopping list reads).\n"
        )
    fr = exp.get("frames")
    if fr and fr.get("cross"):  # an older version of the same server reports as it always did
        L.append("## Enhancement frames\n")
        L.append(
            f"The client has no frame data. Borrowed by name: {fr['by_name']}; by set type "
            f"(conversion group): {fr['by_set']}; none ({len(fr['none'])}): "
            f"{', '.join(fr['none']) or 'none'}\n"
        )
    ic = exp.get("icons")
    if ic:
        L.append("## Icons\n")
        L.append(
            "Every icon this server shows is its own copy (public/assets/<server>/), so a later "
            f"Homecoming redraw can't change it (this server's newest version sets the art for all "
            f"its versions). {ic['same']} are the same art as the shared icons "
            "(difference under 2 of 255) and copy the shared file; the rest:\n"
        )
        for kind, rows in ic["changed"].items():
            if rows:
                L.append(
                    f"- Redrawn {kind} ({len(rows)}; difference in brackets, under 8 is worth a "
                    "look): " + ", ".join(f"{n} ({d})" for n, d in rows)
                )
        for name, piggs in ic.get("conflicts", []):
            L.append(
                f"- Different art in more than one pigg, {name}: {', '.join(piggs)} (the last "
                "is used; check which the game shows)"
            )
        for k, what in (
            ("new", "Not in the shared icons"),
            ("shared_fallback", "No texture of its own, a copy of the shared icon"),
            ("missing", "No texture at all"),
        ):
            for kind, names in ic[k].items():
                if names:
                    L.append(f"- {what}, {kind} ({len(names)}): " + ", ".join(names))
        L.append("")
    if not config.SERVER.shared_assets:
        from pipeline import compare

        L.extend(compare.report_section(config.SERVER.id, m["dataVersion"], exp["root"]))
    mm = exp.get("mids")
    if mm and mm.get("none"):
        L.append("## Mids map\n\nNone: MidsReborn has no database for this server.\n")
    elif mm and mm.get("skipped"):
        extra = (
            f" mids-map.json was carried forward from {mm['carried_from']} and may be stale."
            if mm.get("carried_from")
            else ""
        )
        L.append(f"## Mids map\n\nSkipped: {mm['skipped']}.{extra}\n")
    elif mm:
        L.append("## Mids map (MidsReborn is a reference, not a source of truth)\n")
        L.append(
            f"{mm['enh_total']} Mids enhancements, {mm['powers_total']} Mids powers mapped, "
            f"{mm['renames_used']} power renames, {mm['bytes']} bytes. Unmapped enhancements "
            f"({len(mm['unmapped_enh'])}): {', '.join(mm['unmapped_enh'][:40]) or 'none'}\n"
        )
    if assets and "added" in assets:
        L.append("## Assets\n")
        L.append("Not the default version: only icons public/assets lacked were added; nothing was overwritten.\n")
        for k, v in assets["added"].items():
            if v:
                L.append(f"- Added {k} ({len(v)}): {', '.join(v)}")
        for k, v in assets["missing"].items():
            if v:
                L.append(f"- Missing {k} ({len(v)}): {', '.join(v)}")
        L.append("")
    elif assets:
        L.append("## Assets\n")
        L.append(", ".join(f"{k}: {v}" for k, v in assets["counts"].items()) + "\n")
        for k, v in assets["missing"].items():
            if v:
                L.append(f"- Missing {k} ({len(v)}): {', '.join(v)}")
        L.append("")
    if val:
        L.append(
            "## Validation vs MidsReborn (a reference: disagreements are evidence to check, not errors in our data)\n"
        )
        n = val["names"]
        L.append(
            f"Display names: {n['same']} of {n['in_both']} powers match; {n['different']} "
            "differ (I28 renames, Mids typos, Mids-only conventions). First differences "
            "(power, Mids, game):\n"
        )
        for fn, a, b in n["examples"][:20]:
            L.append(f'- `{fn}`: Mids "{a}" -> game "{b}"')
        rows = val["attribs"]["rows"]
        low = [r for r in rows if r["agree"] < 0.99 and r["pairs"] >= 5]
        L.append(
            f"\nAttribute labels: {len(rows) - len(low)} of {len(rows)} offsets agree with "
            f">= 99% of paired Mids effects. Unlabelled offsets: "
            f"{val['attribs']['unlabelled'] or 'none'}. Offsets below 99% (needs review; "
            "pairing is by table+scale, so ambiguous pairs and Mids conventions show here):\n"
        )
        L.append("| Offset | Attribute | Pairs | Agree | Example (power, ours, aspect, Mids types) |")
        L.append("|---|---|---|---|---|")
        for r in low:
            ex = r["examples"][0] if r["examples"] else ""
            L.append(f"| {r['offset']} | {r['name']} | {r['pairs']} | {r['agree']:.3f} | {ex} |")
        L.append("\nArchetypes at level 50 (game vs Mids):\n")
        L.append("| AT | HP | HP cap | Res cap | Mids (HP, cap, res) | Match |\n|---|---|---|---|---|---|")
        for a in val["archetypes"]:
            L.append(
                f"| {a['at']} | {a['hp50']} | {a['hpcap50']} | {a['rescap50']} | {a['mids']} | "
                f"{'yes' if a['match'] else 'NO'} |"
            )
        e = val["enhance"]
        L.append(
            f"\nEnhancements: TO scale {e['grade']['TO']:.4f} (Mids .083), SO {e['grade']['SO']:.4f} "
            f"(Mids .333); IO L25 A {e['io'][25]['A']:.4f} (Mids .320); IO L50 "
            + ", ".join(f"{k} {v:.4f}" for k, v in e["io"][50].items())
            + " (Mids A .424, B .255, C .509, D .764)."
        )
        L.append(
            f"ED start thresholds by boost type: {e['ed']} (Mids A .7/.9/1.0, B .4/.5/.6, "
            "C .8/1.0/1.2, D 1.2/1.5/1.8).\n"
        )
    return "\n".join(L) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument(
        "--server",
        choices=sorted(config.SERVERS),
        default=config.HOMECOMING.id,
        help="game server whose client to read (default homecoming)",
    )
    ap.add_argument("--force", action="store_true", help="ignore the decode cache")
    ap.add_argument("--no-assets", action="store_true")
    ap.add_argument("--no-validate", action="store_true")
    ap.add_argument("--game-version", help='game version id, e.g. "i28p4" (names the data folder)')
    ap.add_argument("--game-label", help='label shown in the app, e.g. "Issue 28, Page 4"')
    ap.add_argument("--make-default", action="store_true", help="make this version the default in versions.json")
    ap.add_argument(
        "--frames-from",
        metavar="VERSION",
        help="borrow enhancement frames from this version (<version> or <server>/<version>) when the client has none",
    )
    ap.add_argument(
        "--overwrite-published",
        action="store_true",
        help="replace a version folder made from a different client (normally refused)",
    )
    ap.add_argument(
        "--refresh-mids-map",
        action="store_true",
        help="replace an existing version folder's mids-map.json (normally kept)",
    )
    args = ap.parse_args()
    config.select_server(args.server)

    dv, dl = default_game_version()
    version = args.game_version or dv
    label = args.game_label or (dl if not args.game_version else None) or version
    if not version:
        print(
            f"error: no game version: pass --game-version or set {args.server}.gameVersion in pipeline/patch-watch.json"
        )
        return 2
    if not config.valid_version_id(version):
        print(
            f"error: invalid game version id {version!r} (lower-case letters, digits, '-' and '_', "
            "not a server's folder name)"
        )
        return 2
    named = config.version_server(version)
    if named.id != config.SERVER.id:
        want = (
            f"start with {config.SERVER.version_prefix!r}"
            if config.SERVER.version_prefix
            else f"not start with {named.version_prefix!r}"
        )
        print(
            f"error: game version id {version!r} reads as {named.id}'s: {args.server}'s ids must {want} "
            "(the app tells a share code's server from its version id)"
        )
        return 2
    owner = version_owner(version)
    if owner:
        print(f"error: game version id {version!r} is already {owner}'s; every version id names one server")
        return 2

    config.preflight()
    cd = current_default()
    if cd is None and any((p / "core.json").is_file() for p in config.DATA_OUT.glob("*/")):
        # without the index this run can't tell the default from an older version, and an older
        # client taken for the default would overwrite the shared assets
        rel = config.DATA_OUT.relative_to(config.REPO).as_posix()
        print(
            f"error: {rel}/versions.json is missing or unreadable while version folders exist; "
            f"restore it (git checkout {rel}/versions.json) and re-run"
        )
        return 2
    is_default = args.make_default or cd is None or cd == version
    report_path = config.report_path(version, is_default)
    from pipeline import export
    from pipeline.ids import IdRegistry

    IdRegistry()  # refuses to run when the ids file is missing/empty but the server's data exists

    data = live.load(force=args.force)
    # health gate: decide before anything is written
    partial = sum(v["partial"] for v in data.health.values())
    if partial:
        bad = ", ".join(k for k, v in data.health.items() if v["partial"])
        msg = f"decode health gate FAILED: {partial} partial records ({bad}); nothing was written"
        config.atomic_write(report_path, config.scrub(render_failure(data, msg)))
        print(f"error: {msg}")
        return 1

    exp = export.write(
        data,
        version,
        args.frames_from,
        overwrite_published=args.overwrite_published,
        refresh_mids_map=args.refresh_mids_map,
        assets=not args.no_assets,
        add_only_icons=not is_default,
    )
    warnings = list(exp["warnings"])
    root = exp["root"]
    assets = None
    if not args.no_assets and config.SERVER.shared_assets:
        from pipeline.assets import export_assets

        assets = export_assets.run(root) if is_default else export_assets.add_missing_icons(root)
    # (another server's icons were settled in export.write: they decide names in its data)
    val = None
    if not args.no_validate and config.SERVER.mids:
        if config.mids_available():
            try:
                from pipeline.validate import mids

                val = mids.run(data)
            except Exception as e:  # noqa: BLE001 -- Mids is an untrusted reference
                warnings.append(f"WARNING: Mids validation skipped ({type(e).__name__}: {e})")
        else:
            warnings.append(f"WARNING: Mids validation skipped (no MidsReborn data at {config.MIDS_DATA})")
    default = export.write_indexes(version, label, exp["manifest"]["hash"], args.make_default)
    # the report is committed: no machine paths in it (a warning can quote one)
    text = config.scrub(render_report(data, exp, assets, val, warnings))
    config.atomic_write(report_path, text)
    print(f"wrote {report_path} (version {version}, hash {exp['manifest']['hash']}, default {default})")
    for w in warnings:
        print(w)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
