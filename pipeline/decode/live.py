"""Decode every live bin the planner needs (Homecoming's or another server's), with health stats and a local cache.

Result (`LiveData`) holds raw decoded records exactly as the client parse tables describe them;
labelling and trimming happen later in export.py. The cache key is the sha1 of the exe and the two
pigg inputs plus a sha1 over the decoder source, so a client patch or a decoder change forces a
fresh decode (file dates play no part).
"""

from __future__ import annotations

import hashlib
import os
import pickle
import time
from dataclasses import dataclass, field

from pipeline import config
from pipeline.coh import p7reader as P
from pipeline.coh.messages import decode_messages
from pipeline.label.attribs import all_attributes

CACHE_VERSION = 9


@dataclass
class LiveData:
    """Raw decoded client data."""

    powers: list
    powersets: list
    powercats: list
    classes: list
    boostsets: list
    origins: list
    attrib_names: dict
    dim_returns: list
    schedules: dict
    boost_effect: dict  # {"above": [...], "below": [...], "boosters": [...]}
    exemplar: dict  # {"Limits", "Weights", "PreClamp", "PostClamp"}
    messages: dict  # {key: English text}
    attribs: dict  # {offset: {"name", "aliases", "kind"}}
    enums: dict  # {"power.Type": {int: name}, "mod.Aspect": {...}, ...}
    health: dict = field(default_factory=dict)
    fingerprint: dict = field(default_factory=dict)
    # villain defs, trimmed to what pets need: {"Name", "Class", "Power": [{"PowerCategory",
    # "PowerSet", "Power"}], "DisplayName": its first level's first name's message key,
    # "VillainGroup": its group (`group target>`: Supremacy reaches "MastermindPets")}
    # (villaindef.bin)
    villains: list = field(default_factory=list)
    # villain classes, trimmed: {"Name", "ModTable", and the attribute tables a pet's stats read,
    # each as the archetypes have them ([{attribute: [per level]}]): CLASS_TABLES}
    # (villain_classes.bin)
    villain_classes: list = field(default_factory=list)
    # the client's EntCreate param struct (a mod's Params of type 3) in serialized order:
    # [(field name, is a string earray)]
    ent_create_layout: list = field(default_factory=list)


_SHA_MEMO: dict[tuple, str] = {}


def sha1(path) -> str:
    """SHA-1 of a file (memoized per process so a run hashes each input once)."""
    key = str(path)
    if key not in _SHA_MEMO:
        h = hashlib.sha1()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        _SHA_MEMO[key] = h.hexdigest()
    return _SHA_MEMO[key]


def decoder_hash() -> str:
    """@return SHA-1 over the decoder source: tools/*.py, pipeline/coh/*.py, pipeline/decode/*.py."""
    h = hashlib.sha1()
    # every module whose output the cache holds (label/ makes LiveData.attribs)
    for folder in (
        config.TOOLS_DIR,
        config.REPO / "pipeline" / "coh",
        config.REPO / "pipeline" / "decode",
        config.REPO / "pipeline" / "label",
    ):
        for f in sorted(folder.glob("*.py")):
            h.update(f"{folder.name}/{f.name}\n".encode())
            h.update(f.read_bytes().replace(b"\r\n", b"\n"))  # line endings must not change the key
            h.update(b"\n--\n")
    return h.hexdigest()


def _fingerprint() -> dict:
    """@return The decode cache key: input file hashes plus the decoder source hash."""
    fp = {p.name: sha1(p) for p in (config.EXE, config.BIN_PIGG, config.POWERS_PIGG)}
    fp["decoder"] = decoder_hash()
    return fp


def _earray(member: str, table, pigg=None, inline_links=False, health=None):
    res = P.decode_earray(P.load_member(pigg or config.BIN_PIGG, member), table, inline_links=inline_links)
    if health is not None:
        health[member] = {
            "records": len(res.records),
            "clean": res.clean,
            "partial": len(res.partial),
            "partial_examples": res.partial[:5],
        }
    return res.records


def _single(member: str, table, wrapped=False, health=None):
    data = P.load_member(config.BIN_PIGG, member)
    _, body, pool = P.pd.read_header(data)
    r = P.P7Reader(data, pool)
    r.pos = body
    if wrapped:
        r.u32()  # outer single-struct datasum (schedules.bin)
    out = r.read_table(table)
    if health is not None:
        health[member] = {"records": 1, "clean": 1, "partial": 0, "end": r.pos, "size": len(data)}
    return out


def decode_all(verbose=True) -> LiveData:
    """Decode the live bins (no cache)."""
    import coh_exe  # from the repo tools/ folder via p7reader's path setup

    t0 = time.time()
    health: dict = {}
    x = P.exe()
    bp = coh_exe.basepower_table(x)
    am = coh_exe.attribmod_inner_table(x)
    enums = {
        "power.Type": P.enum_of(bp, "Type"),
        "power.EffectArea": P.enum_of(bp, "EffectArea"),
        "power.Target": P.enum_of(bp, "Target"),
        "power.TargetVisibility": P.enum_of(bp, "TargetVisibility"),
        "power.AttackTypes": P.enum_of(bp, "AttackTypes"),
        "power.EntsAffected": P.enum_of(bp, "EntsAffected"),
        "mod.Aspect": P.enum_of(am, "Aspect"),
        "mod.Type": P.enum_of(am, "Type"),
        "mod.Target": P.enum_of(am, "Target"),
        "mod.ApplicationType": P.enum_of(am, "ApplicationType"),
        "mod.StackType": P.enum_of(am, "StackType"),
        "mod.CasterStackType": P.enum_of(am, "CasterStackType"),
        "mod.Flags": P.enum_of(am, "Flags"),  # bit index -> name (2-word bit array)
        "effect.Flags": P.enum_of(next(c for c in bp if c.name == "Effect").subtable, "Flags"),
    }
    if verbose:
        print("decoding powers.bin ...", flush=True)
    powers = _earray("bin/powers.bin", bp, pigg=config.POWERS_PIGG, health=health)
    powersets = _earray("bin/powersets.bin", coh_exe.powerset_table(x), health=health)
    powercats = _earray("bin/powercats.bin", coh_exe.powercat_table(x), health=health)
    classes = _earray(
        "bin/classes.bin", P.pick_table("PrimaryCategory", {"Name", "PrimaryCategory", "ModTable"}), health=health
    )
    boostsets = _earray(
        "bin/boostsets.bin",
        P.pick_table("ConversionGroups", {"Name", "DisplayName", "Powers"}),
        inline_links=True,
        health=health,
    )
    dim_returns = _earray("bin/dim_returns.bin", P.pick_table("AttribReturnSet", {"Default", "Boost"}), health=health)
    attrib_names = _single(
        "bin/attrib_names.bin", P.pick_table("StackKey", {"Damage", "Defense", "Boost"}), health=health
    )
    eff = P.pick_table("Effectiveness", {"Effectiveness"})
    boost_effect = {
        k: _single(f"bin/boost_effect_{k}.bin", eff, health=health)["Effectiveness"]
        for k in ("above", "below", "boosters")
    }
    exemplar = _single("bin/exemplar_handicaps.bin", P.pick_table("PreClamp", {"Limits", "Weights"}), health=health)
    schedules = _single(
        "bin/schedules.bin", P.pick_table("AssignableBoost", {"Power", "AssignableBoost"}), wrapped=True, health=health
    )
    origins = _origins(health)
    if verbose:
        print("decoding villain defs and classes ...", flush=True)
    villains, villain_classes = _villains(health)
    ent_create_layout = _ent_create_layout()
    messages = decode_messages(P.load_member(config.BIN_PIGG, "bin/clientmessages-en.bin"))
    health["bin/clientmessages-en.bin"] = {"records": len(messages), "clean": len(messages), "partial": 0}
    attribs = all_attributes()
    if verbose:
        print(f"decoded in {time.time() - t0:.1f}s", flush=True)
    return LiveData(
        powers=powers,
        powersets=powersets,
        powercats=powercats,
        classes=classes,
        boostsets=boostsets,
        origins=origins,
        attrib_names=attrib_names,
        dim_returns=dim_returns,
        schedules=schedules,
        boost_effect=boost_effect,
        exemplar=exemplar,
        messages=messages,
        attribs=attribs,
        enums=enums,
        health=health,
        villains=villains,
        villain_classes=villain_classes,
        ent_create_layout=ent_create_layout,
    )


def _ent_create_layout() -> list:
    """The client's EntCreate param struct, as its Params stash table lays it out.

    Clients differ: Homecoming's has a CostumeEffect word that Thunderspy's lacks.

    @return [(field name, is a string earray)] in serialized order.
    @raise RuntimeError When the client has no such table.
    """
    x = P.exe()
    seen = set()
    for va in P.field_entries(x, "PriorityList"):
        try:
            start = x.find_table_start(va)
        except Exception:  # noqa: BLE001 -- not a parse entry
            continue
        if start in seen:
            continue
        seen.add(start)
        cols = x.extract(start)
        names = {c.name for c in cols}
        if {"EntityDef", "Class", "Power"} <= names and "Attrib" not in names:
            return ent_create_layout_of(cols)
    raise RuntimeError("the client has no EntCreate param table")


def ent_create_layout_of(cols) -> list:
    """The serialized fields of a param parse table, as P7Reader.read_table reads a struct.

    Structural entries, aliases (TOK_REDUNDANTNAME) and columns kept out of bins (TOK_NOBIN) take
    no word.

    @param cols The table (list[Column]).
    @return [(field name, is an earray)] in serialized order.
    """
    return [
        (c.name, bool(c.type & P.PB.TOK_EARRAY))
        for c in cols
        if P.PB.tok_type(c.type) not in P._SKIP and not c.type & (P.PB.TOK_REDUNDANTNAME | P.TOK_NOBIN)
    ]


def _villain_table():
    """The client's VillainDef parse table, nameless columns included.

    It serializes two nameless ints after ScriptDef, which the usual extraction (that stops at the
    first nameless entry) would leave out, leaving every record 8 bytes short.

    @return The table (list[Column]).
    @raise RuntimeError When the client has no such table.
    """
    x = P.exe()
    seen = set()
    for va in P.field_entries(x, "SpawnLimitMission"):
        try:
            start = x.find_table_start(va)
        except Exception:  # noqa: BLE001 -- not a parse entry
            continue
        if start in seen:
            continue
        seen.add(start)
        cols = x.extract(start, anonymous=True)
        if {"Name", "Class", "Power", "Level", "GroupDescription"} <= {c.name for c in cols}:
            # the table opens with Name (ParseVillainDef); the scan back can run into a
            # StaticDefine just before it (an older Homecoming client's Inverse, Angel, ...)
            return cols[next(i for i, c in enumerate(cols) if c.name == "Name") :]
    raise RuntimeError("the client has no VillainDef parse table")


# a villain class's attribute tables a pet's stats read (Exporter.build_henchmen), as classes.bin's
# archetypes have them
CLASS_TABLES = (
    "AttribBase",
    "AttribMin",
    "AttribMaxTable",
    "AttribMaxMaxTable",
    "StrengthMaxTable",
    "ResistanceMaxTable",
)


def _villains(health) -> tuple[list, list]:
    """Villain defs and villain classes, trimmed to what pseudo-pets need (export.Exporter.build_pets).

    The client's power info totals the damage of a pet whose villain def it finds, with that def's
    class (villain_classes.bin), so both are decoded whole and checked by the health gate. A def's
    VillainGroup is an index into villaingroups.bin (villainGroupGetName), kept by name; a client
    without that bin leaves every group empty (only Supremacy's reach to henchmen reads it), so it
    is not part of the health gate.

    @param health Decode health, filled in for both bins.
    @return (villain defs, villain classes).
    """
    defs = _earray("bin/villaindef.bin", _villain_table(), health=health)
    try:
        groups = [
            g.get("Name") or ""
            for g in _earray(
                "bin/villaingroups.bin", P.pick_table("DisplaySingluar", {"Name", "DisplayName", "DisplaySingluar"})
            )
        ]
    except (StopIteration, ValueError) as e:  # no such bin, or one the pigg can't give whole
        print(f"warning: villain groups not read ({type(e).__name__}); pets get no group", flush=True)
        groups = []

    def group(v: dict) -> str:
        i = v.get("VillainGroup")
        return groups[i] if isinstance(i, int) and 0 <= i < len(groups) else ""

    villains = [
        {
            "Name": v.get("Name") or "",
            "Class": v.get("Class") or "",
            "Power": [
                {k: r.get(k) or "" for k in ("PowerCategory", "PowerSet", "Power")} for r in v.get("Power") or []
            ],
            "DisplayName": _first_display_name(v),
            "VillainGroup": group(v),
            # a pet made from this def gets a copy of its creator's strength mods
            # (character_CreatePet, character_pet.c)
            "CopyCreatorMods": 1 if v.get("CopyCreatorMods") else 0,
        }
        for v in defs
    ]
    classes = _earray(
        "bin/villain_classes.bin",
        P.pick_table("PrimaryCategory", {"Name", "PrimaryCategory", "ModTable"}),
        health=health,
    )
    villain_classes = [
        {
            "Name": c.get("Name") or "",
            "ModTable": c.get("ModTable") or [],
            **{k: [_first_row(c.get(k))] if _first_row(c.get(k)) else [] for k in CLASS_TABLES},
        }
        for c in classes
    ]
    return villains, villain_classes


def _first_display_name(vdef: dict) -> str:
    """@return The message key of a villain def's first level's first display name (the name the
    client's power info gives the pet: levels[0]->displayNames[0]), or ""."""
    levels = vdef.get("Level") or []
    names = (levels[0].get("DisplayNames") or []) if levels and isinstance(levels[0], dict) else []
    return names[0] if names and isinstance(names[0], str) else ""


def _first_row(rows) -> dict:
    """@return The first row of a class's attribute table (one per class: {attribute: [per level]}), or {}."""
    return rows[0] if rows and isinstance(rows[0], dict) else {}


def _origins(health) -> list:
    """origins.bin (Name, DisplayName, DisplayHelp, DisplayShortHelp, Icon per origin). Several
    small tables share those column names, so accept the first one that decodes cleanly."""
    data = P.load_member(config.BIN_PIGG, "bin/origins.bin")
    want = {"Name", "DisplayName", "DisplayHelp", "DisplayShortHelp", "Icon"}
    tried = set()
    x = P.exe()
    for va in P.field_entries(x, "DisplayShortHelp"):
        try:
            start = x.find_table_start(va)
        except Exception:  # noqa: BLE001
            continue
        if start in tried:
            continue
        tried.add(start)
        cols = x.extract(start)
        if not want <= {c.name for c in cols} or len(cols) > 12:
            continue
        try:
            res = P.decode_earray(data, cols)
        except Exception:  # noqa: BLE001
            continue
        if res.records and not res.partial:
            health["bin/origins.bin"] = {"records": len(res.records), "clean": res.clean, "partial": 0}
            return res.records
    health["bin/origins.bin"] = {
        "records": 0,
        "clean": 0,
        "partial": 1,
        "partial_examples": ["origins table not found"],
    }
    return []


def load(force=False, verbose=True) -> LiveData:
    """Decode with a pickle cache in config.CACHE_DIR, one file per server, client and decoder (the newest few kept)."""
    fp = _fingerprint()
    # one file per decoder and client, so worktrees on different branches don't overwrite each other's
    key = hashlib.sha1(repr((CACHE_VERSION, sorted(fp.items()))).encode()).hexdigest()[:12]
    cache = config.CACHE_DIR / f"{config.CACHE_STEM}-{key}.pickle"
    if cache.exists() and not force:
        cached = None
        try:
            with open(cache, "rb") as f:
                ver, cfp, data = pickle.load(f)
            if ver == CACHE_VERSION and cfp == fp:
                cached = data
        except Exception:  # noqa: BLE001 -- stale/corrupt cache, just redecode
            pass
        if cached is not None:
            if verbose:
                print("using cached live decode", flush=True)
            try:
                os.utime(cache)  # the newest-used files are the ones prune_cache keeps
            except OSError:
                pass
            config.prune_cache(config.CACHE_STEM, cache)
            return cached
    data = decode_all(verbose)
    data.fingerprint = fp
    out = config.out_path(cache)
    tmp = config.temp_path(out)
    with open(tmp, "wb") as f:
        pickle.dump((CACHE_VERSION, fp, data), f, protocol=pickle.HIGHEST_PROTOCOL)
    config.replace_file(tmp, out)
    config.prune_cache(config.CACHE_STEM, out)
    return data
