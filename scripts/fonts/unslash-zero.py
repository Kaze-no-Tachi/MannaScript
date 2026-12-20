"""
Atkinson Hyperlegible Next draws its zero with a slash and has no OpenType feature to turn it off, so
"2026" read "2Ø26". This redraws the zero (and the tabular zero, which reuses it) as a plain ring in the
bundled WOFF2 files: the two inner pieces split by the slash become one inner contour, the outer contour
mapped onto their combined box, so the stroke weights stay the font's own. Run once when the font is
updated (pip install fonttools brotli; python scripts/fonts/unslash-zero.py). The font is under the SIL
Open Font License 1.1 with no Reserved Font Name; the modified files keep the license.
"""
import glob
import os
import sys
from fontTools.ttLib import TTFont


def bbox(pts):
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def unslash(path):
    font = TTFont(path)
    glyf = font['glyf']
    g = glyf['zero']
    if g.isComposite() or g.numberOfContours != 3:
        print(f'{os.path.basename(path)}: zero has {g.numberOfContours} contours, left as is')
        return
    coords = list(g.coordinates)
    flags = list(g.flags)
    ends = list(g.endPtsOfContours)
    contours = []
    start = 0
    for e in ends:
        contours.append((coords[start:e + 1], flags[start:e + 1]))
        start = e + 1
    sizes = [(b[2] - b[0]) * (b[3] - b[1]) for b in (bbox(c[0]) for c in contours)]
    outer_i = sizes.index(max(sizes))
    outer_pts, outer_flags = contours[outer_i]
    inner_pts = [p for i, c in enumerate(contours) if i != outer_i for p in c[0]]
    ox0, oy0, ox1, oy1 = bbox(outer_pts)
    ix0, iy0, ix1, iy1 = bbox(inner_pts)
    sx = (ix1 - ix0) / (ox1 - ox0)
    sy = (iy1 - iy0) / (oy1 - oy0)
    # The outer contour mapped onto the inner box, in reverse order so it winds the other way (a hole).
    new_inner = [(round(ix0 + (x - ox0) * sx), round(iy0 + (y - oy0) * sy)) for x, y in reversed(outer_pts)]
    new_flags = list(reversed(outer_flags))
    from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
    g.coordinates = GlyphCoordinates(list(outer_pts) + new_inner)
    g.flags = bytearray([f & 0x01 for f in list(outer_flags) + new_flags])
    g.endPtsOfContours = [len(outer_pts) - 1, len(outer_pts) + len(new_inner) - 1]
    g.numberOfContours = 2
    if hasattr(g, 'program'):
        from fontTools.ttLib.tables import ttProgram
        g.program = ttProgram.Program()
        g.program.fromBytecode(b'')
    g.recalcBounds(glyf)
    font.flavor = 'woff2'
    font.save(path)
    print(f'{os.path.basename(path)}: zero redrawn without the slash')


if __name__ == '__main__':
    files = sys.argv[1:] or glob.glob(os.path.join(os.path.dirname(__file__), '..', '..', 'static', 'fonts', 'AtkinsonHyperlegibleNext-*.woff2'))
    for f in files:
        unslash(f)
