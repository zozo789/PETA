/*
 * Layer bangunan ringan (pengganti L.geoJson untuk puluhan ribu poligon).
 *
 * Kenapa ringan:
 *  - Data padat (selisih bilangan bulat), dimuat HANYA saat pertama dibutuhkan
 *    (zoom >= minZoom) atau di waktu senggang browser - bukan saat halaman dibuka.
 *  - Digambar per-tile di <canvas> (hanya bangunan yang terlihat), bukan puluhan ribu
 *    elemen SVG/objek Leaflet. Zoom & geser tetap mulus, memori kecil.
 *  - Satu path per tile -> satu kali fill & stroke.
 *
 * Pakai:  new L.BangunanLayer({ src: 'data/Bangunanperkelurahan_84.js', pane: '...' })
 * Format data dibuat oleh tools/optimasi_bangunan.py
 */
(function () {
    'use strict';

    var store = null;          // data yang sudah didekode (dipakai bersama semua instance)
    var antrean = [];          // callback yang menunggu data
    var memuat = false;

    function dekode(d) {
        var P = d.p, ox = d.o[0], oy = d.o[1], n = 0, nr = 0, i, j, k;
        for (i = 0; i < P.length; i++) {
            nr += P[i].length;
            for (j = 0; j < P[i].length; j++) n += P[i][j].length >> 1;
        }
        var X = new Float64Array(n), Y = new Float64Array(n);
        var rS = new Uint32Array(nr + 1), pS = new Uint32Array(P.length + 1);
        var items = new Array(P.length);
        var pi = 0, ri = 0, x, y, lon, lat, s, f;
        var PI = Math.PI;
        for (i = 0; i < P.length; i++) {
            pS[i] = ri;
            var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (j = 0; j < P[i].length; j++) {
                var r = P[i][j];
                rS[ri++] = pi;
                x = 0; y = 0;
                for (k = 0; k < r.length; k += 2) {
                    x += r[k]; y += r[k + 1];
                    lon = (ox + x) / 1e6; lat = (oy + y) / 1e6;
                    s = Math.sin(lat * PI / 180);
                    f = (lon + 180) / 360;                                   // 0..1 (Web Mercator)
                    var g = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * PI);
                    X[pi] = f; Y[pi] = g; pi++;
                    if (f < minX) minX = f; if (f > maxX) maxX = f;
                    if (g < minY) minY = g; if (g > maxY) maxY = g;
                }
            }
            items[i] = { minX: minX, minY: minY, maxX: maxX, maxY: maxY, i: i };
        }
        rS[ri] = pi; pS[P.length] = ri;
        var tree = rbush(16); tree.load(items);
        // batas data (lat/lng) untuk getBounds()
        var b = tree.data;
        function lat2(g) { return Math.atan(Math.sinh(PI * (1 - 2 * g))) * 180 / PI; }
        store = {
            X: X, Y: Y, rS: rS, pS: pS, tree: tree, jumlah: P.length,
            bounds: L.latLngBounds([lat2(b.maxY), b.minX * 360 - 180], [lat2(b.minY), b.maxX * 360 - 180])
        };
    }

    function muat(src, cb) {
        if (store) return cb();
        antrean.push(cb);
        if (memuat) return;
        memuat = true;
        var sc = document.createElement('script');
        sc.src = src;
        sc.async = true;
        sc.onload = function () {
            try { dekode(window.bangunanData); } catch (e) { if (window.console) console.error('Data bangunan gagal dibaca', e); }
            window.bangunanData = null;                  // lepaskan memori JSON mentah
            var q = antrean; antrean = [];
            q.forEach(function (f) { f(); });
        };
        sc.onerror = function () { memuat = false; if (window.console) console.error('Gagal memuat ' + src); };
        document.head.appendChild(sc);
    }

    L.BangunanLayer = L.GridLayer.extend({
        options: {
            src: 'data/Bangunanperkelurahan_84.js',
            tileSize: 256,
            minZoom: 15,            // di bawah ini tidak digambar & data tidak dimuat
            maxZoom: 28,
            updateWhenIdle: true,   // jangan hitung ulang tile selama menggeser
            keepBuffer: 1,
            fillColor: 'rgba(177,112,69,0.698)',
            color: 'rgba(130,83,51,1.0)',
            weight: 1
        },

        // muat data di waktu senggang (dipanggil dari index.html) supaya zoom pertama tidak menunggu
        preload: function () {
            var self = this;
            var go = function () { muat(self.options.src, function () { }); };
            if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 4000 });
            else setTimeout(go, 1500);
        },

        getBounds: function () {            // FeatureGroup.getBounds() memanggil ini
            return store ? store.bounds : L.latLngBounds([]);
        },

        createTile: function (coords, done) {
            var tile = L.DomUtil.create('canvas', 'leaflet-tile');
            var ukuran = this.getTileSize();
            var dpr = Math.min(window.devicePixelRatio || 1, 2);
            tile.width = ukuran.x * dpr;
            tile.height = ukuran.y * dpr;
            var self = this;
            muat(this.options.src, function () {
                self._gambar(tile, coords, dpr);
                setTimeout(function () { done(null, tile); }, 0);   // harus asinkron (tile belum terdaftar di Leaflet)
            });
            return tile;
        },

        _gambar: function (tile, c, dpr) {
            if (!store) return;
            var o = this.options, S = store;
            var ws = 256 * Math.pow(2, c.z);                 // lebar dunia (px) di zoom ini
            var x0 = c.x * 256, y0 = c.y * 256, m = 2;       // margin 2px agar garis tepi tidak terpotong
            var kand = S.tree.search({
                minX: (x0 - m) / ws, maxX: (x0 + 256 + m) / ws,
                minY: (y0 - m) / ws, maxY: (y0 + 256 + m) / ws
            });
            if (!kand.length) return;
            var ctx = tile.getContext('2d');
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.beginPath();
            var X = S.X, Y = S.Y, rS = S.rS, pS = S.pS;
            for (var a = 0; a < kand.length; a++) {
                var p = kand[a].i;
                for (var r = pS[p]; r < pS[p + 1]; r++) {
                    var s = rS[r], e = rS[r + 1];
                    ctx.moveTo(X[s] * ws - x0, Y[s] * ws - y0);
                    for (var k = s + 1; k < e; k++) ctx.lineTo(X[k] * ws - x0, Y[k] * ws - y0);
                    ctx.closePath();
                }
            }
            ctx.fillStyle = o.fillColor;
            ctx.fill();
            ctx.lineWidth = o.weight;
            ctx.strokeStyle = o.color;
            ctx.lineJoin = 'miter';
            ctx.stroke();
        }
    });
})();
