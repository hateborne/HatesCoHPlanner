"""Extract the compiled-in parse tables and StaticDefine enums from a live
client executable (Homecoming's cityofheroes.exe, Thunderspy's Thunderspy.exe).

This is the authoritative source of the Parse7 struct layouts: the client reads
the .bin files with these very tables, so recovering them removes all guesswork
about Homecoming's field order / inserts (which differ from the leaked OuroV2
parse tables).

A ParseTable in the exe is an array of 48-byte entries:
    +0  const char* name        (pointer into .rdata)
    +8  u32         type         (engine token word: base | flags)
    +16 u64         storeoffset  (byte offset into the in-memory struct)
    +24 s64         param        (fixed-array count / size)
    +32 ParseTable* subtable     (nested struct table, or a StaticDefine for enums)
    +40 ...
The array ends at a "}" entry (TOK_END) or a non-string name pointer.

Token word = engine `StructTokenType` in the low byte, OR'd with flag bits
(see parse_bin: EARRAY 1<<20, FIXED_ARRAY 1<<21, INDIRECT 1<<22, REDUNDANTNAME
1<<8, SERVER_ONLY 1<<16, CLIENT_ONLY 1<<17, PERSIST 1<<18, NO_TRANSACT 1<<19).
parse_bin.BinReader consumes a column straight from this word.

A StaticDefineInt table is a 3-qword header then stride-24 {char* name, s64
value, pad} entries, terminated by a null/!string name.
"""

import struct
import os
from parse_bin import Column

# the client executable: pass a path, or set COH_EXE (the pipeline passes its configured path)
DEFAULT_EXE = os.environ.get("COH_EXE", "cityofheroes.exe")
STRIDE = 48
TOK_END = 0x02
TOK_STRUCT = 0x1D


class CohExe:
    """PE image of cityofheroes.exe with parse-table / enum extraction."""

    def __init__(self, path=DEFAULT_EXE):
        self.path = path
        self.d = open(path, "rb").read()
        self.imgbase, self.imgsize, self.secs = self._parse_pe()
        self._tbl_cache = {}

    # -- PE plumbing --------------------------------------------------------
    def _parse_pe(self):
        d = self.d
        pe = struct.unpack_from("<I", d, 0x3C)[0]
        assert d[pe : pe + 4] == b"PE\x00\x00", "not a PE"
        nsec = struct.unpack_from("<H", d, pe + 6)[0]
        optsz = struct.unpack_from("<H", d, pe + 20)[0]
        magic = struct.unpack_from("<H", d, pe + 24)[0]
        imgbase = (
            struct.unpack_from("<Q", d, pe + 24 + 24)[0]
            if magic == 0x20B
            else struct.unpack_from("<I", d, pe + 24 + 28)[0]
        )
        imgsize = struct.unpack_from("<I", d, pe + 24 + 56)[0]  # SizeOfImage (same place in PE32 and PE32+)
        secbase = pe + 24 + optsz
        secs = []
        for i in range(nsec):
            o = secbase + i * 40
            vsz, va, rsz, ptr = struct.unpack_from("<IIII", d, o + 8)
            secs.append((va, vsz, ptr, rsz))
        return imgbase, imgsize, secs

    def in_image(self, va):
        """Whether va lies inside the loaded image (Thunderspy's is ~29 MB, past the old 16 MiB guess)."""
        return self.imgbase <= va < self.imgbase + self.imgsize

    def va2off(self, va):
        r = va - self.imgbase
        for va0, vsz, ptr, rsz in self.secs:
            if va0 <= r < va0 + vsz:
                foff = ptr + (r - va0)
                return foff if foff < ptr + rsz else None
        return None

    def off2va(self, off):
        for va0, vsz, ptr, rsz in self.secs:
            if ptr <= off < ptr + rsz:
                return self.imgbase + va0 + (off - ptr)
        return None

    def cstr(self, off):
        return self.d[off : self.d.index(0, off)].decode("latin1")

    def _str_at(self, va):
        if not self.in_image(va):
            return None
        so = self.va2off(va)
        if so is None:
            return None
        try:
            s = self.cstr(so)
        except Exception:
            return None
        return s if 1 <= len(s) <= 48 and all(32 <= ord(c) < 127 for c in s) else None

    def _q(self, va):
        return struct.unpack_from("<Q", self.d, self.va2off(va))[0]

    # -- parse table extraction --------------------------------------------
    def _entry_base(self, va):
        """Token base type of the entry at va, or None if it isn't a parse
        entry (name pointer doesn't resolve to a string)."""
        if self._str_at(self._q(va)) is None:
            return None
        return struct.unpack_from("<Q", self.d, self.va2off(va) + 8)[0] & 0xFF

    TOK_START = 0x01

    def find_table_start(self, any_entry_va):
        """Scan back to the first entry of the table. Stops at a table boundary
        (previous entry is TOK_END '}' or not a parse entry). Cryptic tables
        open with a TOK_START '{' marker; if one sits just inside the boundary
        it is the true first column, so we land on it and skip any stray
        metadata entry before it."""
        va = any_entry_va
        while True:
            prev = self._entry_base(va - STRIDE)
            if prev is None or prev == TOK_END:
                break
            va -= STRIDE
        # seek forward to the '{' opener if there is one in the first few entries (never past the
        # entry we came from or this table's '}'). The name must be "{": the tail of a StaticDefine
        # before a table reads as entries too, and one whose value is 1 looks like TOK_START
        # (Thunderspy's boost_effect table follows kOnActivate = 1 ... kOnIncarnateUnequip).
        probe = va
        for _ in range(8):
            base = self._entry_base(probe)
            if base is None or base == TOK_END or probe > any_entry_va:
                break
            if base == self.TOK_START and self._str_at(self._q(probe)) == "{":
                return probe
            probe += STRIDE
        return va

    def entry_va_for_field(self, field_name, lo=None, hi=None):
        """VA(s) of parse-table entries whose name is field_name.

        Every copy of the name string is searched, in file order (Thunderspy's exe holds several
        "PowerSets", and the powercat table points at a later one).
        """
        d = self.d
        name = field_name.encode() + b"\x00"
        hits = []
        soff = d.find(name)
        while soff >= 0:
            sva = self.off2va(soff)
            if sva is not None:
                needle = struct.pack("<Q", sva)
                j = d.find(needle)
                while j >= 0:
                    v = self.off2va(j)
                    if v is not None and (lo is None or lo <= v < hi) and v not in hits:
                        hits.append(v)
                    j = d.find(needle, j + 1)
            soff = d.find(name, soff + 1)
        return hits

    def _empty_name(self, va):
        """@return Whether va points at an empty string (a nameless parse entry's name)."""
        if not self.in_image(va):
            return False
        so = self.va2off(va)
        return so is not None and self.d[so] == 0

    def extract(self, table_va, depth=0, anonymous=False):
        """table_va -> list[Column]; follows struct subtables, caches by VA.

        A table normally ends at its first entry without a printable name. With `anonymous`, an
        entry named "" that has a type is a column too (named ""), and the table ends at the
        `{"", 0}` terminator: the client's VillainDef table serializes two nameless ints after
        ScriptDef. Subtables are read the same way.
        """
        key = (table_va, anonymous) if anonymous else table_va
        if key in self._tbl_cache:
            return self._tbl_cache[key]
        cols = []
        self._tbl_cache[key] = cols  # break cycles
        d = self.d
        for i in range(500):
            eoff = self.va2off(table_va) + i * STRIDE
            name_va = struct.unpack_from("<Q", d, eoff)[0]
            nm = self._str_at(name_va)
            if (
                nm is None
                and anonymous
                and self._empty_name(name_va)
                and struct.unpack_from("<Q", d, eoff + 8)[0] & 0xFFFFFFFF
            ):
                nm = ""
            if nm is None:
                break
            typ = struct.unpack_from("<Q", d, eoff + 8)[0] & 0xFFFFFFFF
            param = struct.unpack_from("<q", d, eoff + 24)[0]
            subva = struct.unpack_from("<Q", d, eoff + 32)[0]
            base = typ & 0xFF
            if base == TOK_END:
                break
            sub = enum = None
            if base == TOK_STRUCT and self.in_image(subva):
                sub = self.extract(subva, depth + 1, anonymous)
            elif self.in_image(subva):
                enum = subva
            cols.append(Column(nm, typ, param if param > 0 else 0, subtable=sub, enum=enum))
        return cols

    # -- StaticDefine enum extraction --------------------------------------
    def extract_enum(self, va, maxn=400):
        """StaticDefineInt table va -> {value: name}."""
        off = self.va2off(va)
        if off is None:
            return {}
        d = self.d
        base = None
        for i in range(8):
            if self._str_at(struct.unpack_from("<Q", d, off + i * 8)[0]) is not None:
                base = off + i * 8
                break
        if base is None:
            return {}
        out = {}
        for i in range(maxn):
            o = base + i * 24
            nm = self._str_at(struct.unpack_from("<Q", d, o)[0])
            if nm is None:
                break
            val = struct.unpack_from("<q", d, o + 8)[0]
            out.setdefault(val, nm)
        return out


# Known table anchors in the current I28 build (field names resolve the VA, so
# these survive address shifts across patches as long as the fields exist).
def load(path=DEFAULT_EXE):
    return CohExe(path)


def basepower_table(exe):
    """The BasePower parse table (the one with the Effect/AttribMod structs)."""
    for va in exe.entry_va_for_field("FullName"):
        cols = exe.extract(exe.find_table_start(va))
        if any(c.name == "Effect" and (c.type & 0xFF) == TOK_STRUCT for c in cols):
            return cols
    raise RuntimeError("BasePower table not found")


def attribmod_inner_table(exe):
    bp = basepower_table(exe)
    eff = next(c for c in bp if c.name == "Effect").subtable
    return next(c for c in eff if c.name == "AttribMod").subtable


def _pick_table(exe, field, must_have):
    for va in exe.entry_va_for_field(field):
        cols = exe.extract(exe.find_table_start(va))
        names = {c.name for c in cols}
        if must_have <= names:
            return cols
    raise RuntimeError(f"table with {must_have} not found via {field}")


def powerset_table(exe):
    return _pick_table(exe, "SetBuyRequires", {"FullName", "Name", "Powers"})


def powercat_table(exe):
    return _pick_table(exe, "PowerSets", {"Name", "PowerSets"})


if __name__ == "__main__":
    exe = load()
    bp = basepower_table(exe)
    print(f"BasePower: {len(bp)} columns; struct earrays:", [c.name for c in bp if (c.type & 0xFF) == TOK_STRUCT])
    am = attribmod_inner_table(exe)
    print(f"inner AttribMod: {len(am)} columns")
