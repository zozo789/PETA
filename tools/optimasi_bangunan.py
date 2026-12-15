#!/usr/bin/env python3
"""
Memadatkan layer bangunan hasil export qgis2web.

  python3 tools/optimasi_bangunan.py  <file_export_asli.js>  [output.js]

Contoh (setelah export ulang dari QGIS):
  python3 tools/optimasi_bangunan.py data_asli/Bangunanperkelurahan_84.js data/Bangunanperkelurahan_84.js

Yang dilakukan:
  - membuang atribut (tidak dipakai: layer bangunan tidak interaktif & tidak ikut pencarian)
  - koordinat dibulatkan ke 1e-6 derajat (~11 cm), disimpan sebagai selisih bilangan bulat
  - arah cincin diseragamkan (luar = berlawanan jarum jam, lubang = searah jarum jam)
  - titik ganda berurutan dibuang
Hasilnya dibaca oleh js/bangunan-layer.js (digambar per-tile di canvas, dimuat saat dibutuhkan).
"""
import json, sys, os

src = sys.argv[1] if len(sys.argv) > 1 else 'data/Bangunanperkelurahan_84.js'
dst = sys.argv[2] if len(sys.argv) > 2 else src

txt = open(src, encoding='utf-8').read()
fc = json.loads(txt[txt.index('{'):].rstrip().rstrip(';'))

def area2(r):               # 2 x luas bertanda (positif = berlawanan jarum jam)
    return sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1)) + \
           (r[-1][0] * r[0][1] - r[0][0] * r[-1][1])

polys = []
for f in fc['features']:
    g = f.get('geometry')
    if not g:
        continue
    parts = [g['coordinates']] if g['type'] == 'Polygon' else \
            g['coordinates'] if g['type'] == 'MultiPolygon' else []
    for rings in parts:                       # satu Polygon = beberapa cincin
        out = []
        for k, ring in enumerate(rings):
            pts, last = [], None
            for c in ring:
                p = (round(c[0] * 1e6), round(c[1] * 1e6))
                if p != last:
                    pts.append(p); last = p
            if len(pts) > 1 and pts[0] == pts[-1]:
                pts.pop()                      # penutup cincin dibuat saat menggambar
            if len(pts) < 3:
                continue
            ccw = area2(pts) > 0
            if ccw != (k == 0):                # cincin luar CCW, lubang CW
                pts.reverse()
            out.append(pts)
        if out:
            polys.append(out)

ox = min(p[0] for r in polys for ring in r for p in ring)
oy = min(p[1] for r in polys for ring in r for p in ring)

enc = []
for rings in polys:
    pr = []
    for ring in rings:
        flat, px, py = [], 0, 0
        for i, (x, y) in enumerate(ring):
            x -= ox; y -= oy
            flat += [x, y] if i == 0 else [x - px, y - py]
            px, py = x, y
        pr.append(flat)
    enc.append(pr)

body = json.dumps({'v': 1, 'o': [ox, oy], 'p': enc}, separators=(',', ':'))
os.makedirs(os.path.dirname(dst) or '.', exist_ok=True)
with open(dst, 'w', encoding='utf-8') as fh:
    fh.write('/* Bangunan (dipadatkan oleh tools/optimasi_bangunan.py) - dibaca js/bangunan-layer.js */\n')
    fh.write('window.bangunanData=' + body + ';\n')
print('%d bangunan | %.1f MB -> %.2f MB' % (len(polys), len(txt) / 1048576, os.path.getsize(dst) / 1048576))
