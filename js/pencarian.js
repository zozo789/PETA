/*
 * Pencarian peta: kelurahan/daerah, tempat (POI), jalan & sungai.
 *
 * - Tidak butuh library tambahan selain Leaflet.
 * - Indeks dibangun otomatis saat halaman dibuka dari semua variabel data
 *   `json_*` hasil export qgis2web (kecuali layer bangunan yang sangat besar).
 *   Jadi kalau Anda export ulang dari QGIS dengan layer baru, layer itu
 *   ikut bisa dicari tanpa mengubah file ini.
 * - Opsional: baris terakhir "Cari di OpenStreetMap" untuk tempat yang
 *   belum ada di data (butuh internet, hanya jalan saat diklik/Enter).
 */
(function () {
    'use strict';
    if (typeof L === 'undefined' || typeof map === 'undefined') return;

    // ---------- util ----------
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    // huruf kecil, tanpa aksen/tanda baca, singkatan umum dibakukan (jl -> jalan)
    var SINGKATAN = { jl: 'jalan', gg: 'gang', kel: 'kelurahan', kec: 'kecamatan', kab: 'kabupaten', rs: 'rumah sakit' };
    function norm(s) {
        var t = String(s == null ? '' : s).toLowerCase();
        if (t.normalize) t = t.normalize('NFD').replace(/[̀-ͯ]/g, '');
        t = t.replace(/[^a-z0-9]+/g, ' ').trim();
        if (!t) return '';
        return t.split(' ').map(function (w) { return SINGKATAN[w] || w; }).join(' ');
    }
    function labelDariKey(key) {
        return key.replace(/^json_/, '').replace(/_\d+$/, '')
            .replace(/([a-z])([A-Z])/g, '$1 $2');
    }
    var HIGHWAY = {
        trunk: 'Jalan nasional', primary: 'Jalan arteri', secondary: 'Jalan sekunder',
        tertiary: 'Jalan tersier', residential: 'Jalan lingkungan', service: 'Jalan layanan',
        unclassified: 'Jalan lokal', living_street: 'Jalan lingkungan', track: 'Jalan setapak',
        path: 'Jalan setapak', footway: 'Jalan setapak'
    };

    // ---------- bangun indeks ----------
    var entri = [];          // semua hasil yang bisa dicari
    var kunciGaris = {};     // gabungkan ruas jalan/sungai yang namanya sama
    var batas = null;        // perkiraan area data (untuk bias pencarian online)

    function tambahBatas(ll) {
        batas = batas ? batas.extend(ll) : L.latLngBounds(ll, ll);
    }
    function titikPusat(geom) {
        var c = geom.coordinates;
        return geom.type === 'MultiPoint' ? c[0] : c;
    }

    function bangunIndeks() {
        Object.keys(window).forEach(function (key) {
            if (!/^json_/.test(key) || /^json_Bangunan/i.test(key)) return;
            var fc = window[key];
            if (!fc || !fc.features || fc.features.length > 5000) return;
            var labelLayer = labelDariKey(key);
            var ikon = 'markers/' + key.replace(/^json_/, '') + '.svg';

            fc.features.forEach(function (f) {
                var g = f.geometry, p = f.properties || {};
                if (!g) return;

                if (g.type === 'Point' || g.type === 'MultiPoint') {
                    var nama = p.Nama || p.name;
                    if (!nama) return;
                    var xy = titikPusat(g);
                    var ll = L.latLng(xy[1], xy[0]);
                    var kat = p.Kategori || p.KATEGORI || '';
                    tambahBatas(ll);
                    entri.push({
                        tipe: 'poi', nama: String(nama), alamat: p.Alamat || '',
                        sub: [kat || labelLayer, p.Alamat].filter(Boolean).join(' · '),
                        jenis: kat ? labelLayer + ' – ' + kat : labelLayer,
                        ikon: ikon, latlng: ll,
                        n: norm(nama), r: norm([p.Alamat, kat, labelLayer].join(' '))
                    });

                } else if (/Polygon$/.test(g.type) && (p.jenis_kd || p.kel_desa)) {
                    var nm = p.nama || ((p.jenis_kd || 'Kelurahan') + ' ' + p.kel_desa);
                    var lokasi = [p.kecamata && 'Kec. ' + p.kecamata, p.kab_kota, p.provinsi]
                        .filter(Boolean).join(', ');
                    var info = [];
                    if (p.Luas) info.push('Luas: ' + p.Luas);
                    if (p.Penduduk) info.push('Penduduk: ' + p.Penduduk);
                    if (p.Kode_Pos) info.push('Kode pos: ' + parseInt(p.Kode_Pos, 10));
                    entri.push({
                        tipe: 'wilayah', nama: String(nm), alamat: lokasi, sub: lokasi,
                        jenis: p.jenis_kd || 'Kelurahan', info: info, feats: [f],
                        n: norm(nm + ' ' + (p.kel_desa || '')),
                        r: norm([lokasi, p.Kode_Pos && parseInt(p.Kode_Pos, 10), p.kode_kd].join(' '))
                    });

                } else if (/LineString$/.test(g.type)) {
                    var air = !!p.waterway || /^json_Sungai/i.test(key);
                    var nn = air ? (p.Nama || p.name) : (p.NJ || p.name);
                    if (!nn) return;
                    var tipe = air ? 'sungai' : 'jalan';
                    var k = tipe + '|' + norm(nn);
                    var e = kunciGaris[k];
                    if (!e) {
                        var jenis = air
                            ? (p.waterway ? { river: 'Sungai', stream: 'Anak sungai', canal: 'Kanal', drain: 'Saluran' }[p.waterway] || 'Sungai' : 'Sungai')
                            : (p.JJ || HIGHWAY[p.highway] || 'Jalan');
                        e = kunciGaris[k] = {
                            tipe: tipe, nama: String(nn), alamat: '', sub: jenis, jenis: jenis,
                            feats: [], n: norm(nn), r: norm(jenis)
                        };
                        entri.push(e);
                    }
                    e.feats.push(f);
                }
            });
        });
        // area data = gabungan titik; untuk wilayah ambil dari batas peta awal
        try { batas = batas || map.getBounds(); } catch (x) { /* abaikan */ }
    }

    // ---------- pencarian ----------
    var URUTAN = ['wilayah', 'poi', 'jalan', 'sungai'];
    var JUDUL = { wilayah: 'Daerah / Kelurahan', poi: 'Tempat', jalan: 'Jalan', sungai: 'Sungai' };
    var BATAS_GRUP = { wilayah: 6, poi: 20, jalan: 10, sungai: 4 };

    function cari(q) {
        var qn = norm(q);
        if (!qn) return { grup: [], terpotong: 0 };
        var kata = qn.split(' ');
        var hasil = [];
        entri.forEach(function (e) {
            var skor = 0, i, t;
            for (i = 0; i < kata.length; i++) {
                t = kata[i];
                if (e.n.indexOf(t) > -1) {
                    skor += (e.n.indexOf(' ' + t) > -1 || e.n.indexOf(t) === 0) ? 30 : 15;
                } else if (e.r.indexOf(t) > -1) {
                    skor += 4;
                } else {
                    return;     // semua kata harus ketemu
                }
            }
            if (e.n === qn) skor += 200;
            else if (e.n.indexOf(qn) === 0) skor += 80;
            else if (e.n.indexOf(qn) > -1) skor += 40;
            if (e.tipe === 'wilayah') skor += 10;
            hasil.push({ e: e, skor: skor });
        });
        hasil.sort(function (a, b) { return b.skor - a.skor || a.e.nama.localeCompare(b.e.nama, 'id'); });

        var perGrup = {}, skorGrup = {}, terpotong = 0;
        hasil.forEach(function (h) {
            var t = h.e.tipe;
            perGrup[t] = perGrup[t] || [];
            if (skorGrup[t] === undefined) skorGrup[t] = h.skor;       // hasil sudah terurut: yang pertama = terbaik
            if (perGrup[t].length < BATAS_GRUP[t]) perGrup[t].push(h.e); else terpotong++;
        });
        // grup dengan hasil paling relevan tampil paling atas
        var grup = URUTAN.filter(function (t) { return perGrup[t]; })
            .sort(function (a, b) { return skorGrup[b] - skorGrup[a] || URUTAN.indexOf(a) - URUTAN.indexOf(b); })
            .map(function (t) { return { tipe: t, item: perGrup[t] }; });
        return { grup: grup, terpotong: terpotong };
    }

    function saranKosong() {
        var w = entri.filter(function (e) { return e.tipe === 'wilayah'; })
            .sort(function (a, b) { return a.nama.localeCompare(b.nama, 'id'); });
        return w.length ? { grup: [{ tipe: 'wilayah', item: w }], terpotong: 0 } : { grup: [], terpotong: 0 };
    }

    // ---------- sorotan di peta ----------
    map.createPane('pane_cari');
    map.getPane('pane_cari').style.zIndex = 650;
    map.getPane('pane_cari').style.pointerEvents = 'none';
    var sorot = null;
    var popupCari = null;      // popup hasil pencarian yang sedang terbuka
    // dipakai highlightFeature (index.html): selama true, popup hover tidak menimpa popup pencarian
    window.cariPopupTerbuka = function () { return !!(popupCari && map.hasLayer(popupCari)); };

    function hapusSorot() {
        if (sorot) { map.removeLayer(sorot); sorot = null; }
        map.closePopup();
        popupCari = null;
    }
    function popupHtml(e) {
        var h = '<div class="cari-popup"><b>' + esc(e.nama) + '</b>';
        if (e.jenis) h += '<span>' + esc(e.jenis) + '</span>';
        if (e.alamat) h += '<span>' + esc(e.alamat) + '</span>';
        (e.info || []).forEach(function (i) { h += '<span>' + esc(i) + '</span>'; });
        return h + '</div>';
    }
    function titikTerdekatKePusat(layer, pusat) {
        var terbaik = pusat, jarak = Infinity;
        (function telusur(c) {
            if (typeof c[0] === 'number') {
                var d = Math.pow(c[1] - pusat.lat, 2) + Math.pow(c[0] - pusat.lng, 2);
                if (d < jarak) { jarak = d; terbaik = L.latLng(c[1], c[0]); }
            } else { c.forEach(telusur); }
        })(layer);
        return terbaik;
    }

    function tampilkanTitik(ll, e, zoom) {
        sorot = L.marker(ll, {
            pane: 'pane_cari', interactive: false, keyboard: false,
            icon: L.divIcon({ className: '', html: '<div class="cari-pulse"></div>', iconSize: [0, 0] })
        }).addTo(map);
        map.setView(ll, Math.max(map.getZoom(), zoom || 18));
        popupCari = L.popup({ offset: [0, -4] }).setLatLng(ll).setContent(popupHtml(e));
        popupCari.openOn(map);
    }

    function pilih(e) {
        hapusSorot();
        if (e.latlng) {                       // tempat / hasil online berupa titik
            tampilkanTitik(e.latlng, e);
            return;
        }
        var poli = e.tipe === 'wilayah';
        sorot = L.geoJSON(e.feats, {
            pane: 'pane_cari', interactive: false,
            style: function () {
                return poli
                    ? { color: '#ff5722', weight: 3, dashArray: '8 5', fillColor: '#ff5722', fillOpacity: 0.12 }
                    : { color: '#ff5722', weight: 7, opacity: 0.9, lineCap: 'round', lineJoin: 'round' };
            }
        }).addTo(map);
        var b = sorot.getBounds();
        map.fitBounds(b, { padding: [50, 50], maxZoom: poli ? 17 : 18 });
        var pusat = b.getCenter();
        var lokasi = poli ? pusat : titikTerdekatKePusat(e.feats.map(function (f) { return f.geometry.coordinates; }), pusat);
        popupCari = L.popup({ offset: [0, 0] }).setLatLng(lokasi).setContent(popupHtml(e));
        popupCari.openOn(map);
    }

    // ---------- UI ----------
    var ikonTipe = { wilayah: 'fa-map', jalan: 'fa-road', sungai: 'fa-tint', poi: 'fa-map-marker-alt', osm: 'fa-globe' };
    var tampil = [];      // daftar item yang sedang tampil (urutan DOM)
    var aktif = -1;
    var queryAktif = '';

    var Cari = L.Control.extend({
        options: { position: 'topleft' },
        onAdd: function () {
            var c = L.DomUtil.create('div', 'cari-control leaflet-control');
            c.innerHTML =
                '<div class="cari-box">' +
                '<i class="fas fa-search cari-ikon" aria-hidden="true"></i>' +
                '<input class="cari-input" type="text" autocomplete="off" spellcheck="false" ' +
                'placeholder="Cari kelurahan, jalan, tempat…" aria-label="Cari di peta">' +
                '<button class="cari-hapus" type="button" title="Hapus pencarian" aria-label="Hapus pencarian">' +
                '<i class="fas fa-times"></i></button></div>' +
                '<ul class="cari-hasil" role="listbox"></ul>';
            L.DomEvent.disableClickPropagation(c);
            L.DomEvent.disableScrollPropagation(c);
            return c;
        }
    });
    var kontrol = new Cari().addTo(map);
    var el = kontrol.getContainer();
    // taruh di atas tombol zoom
    var sudut = map._controlCorners && map._controlCorners.topleft;
    if (sudut) sudut.insertBefore(el, sudut.firstChild);

    var input = el.querySelector('.cari-input');
    var daftar = el.querySelector('.cari-hasil');
    var tombolHapus = el.querySelector('.cari-hapus');
    // supaya panah/+/- di kotak teks tidak menggeser peta
    L.DomEvent.on(input, 'keydown keypress keyup', L.DomEvent.stopPropagation);

    function tandai(teks, q) {
        var s = esc(teks);
        var kata = String(q).trim().split(/\s+/).filter(Boolean)
            .map(function (k) { return esc(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
        if (!kata.length) return s;
        return s.replace(new RegExp('(' + kata.join('|') + ')', 'ig'), '<mark>$1</mark>');
    }

    function buka() { el.classList.add('terbuka'); }
    function tutup() { el.classList.remove('terbuka'); aktif = -1; }

    function gambarItem(e, q) {
        var li = document.createElement('li');
        li.className = 'cari-item';
        li.setAttribute('role', 'option');
        var ikon = e.ikon
            ? '<img src="' + esc(e.ikon) + '" alt="" onerror="this.parentNode.innerHTML=\'<i class=&quot;fas fa-map-marker-alt&quot;></i>\'">'
            : '<i class="fas ' + ikonTipe[e.tipe] + '"></i>';
        li.innerHTML =
            '<span class="cari-item-ikon">' + ikon + '</span>' +
            '<span class="cari-item-teks"><div class="cari-item-nama">' + tandai(e.nama, q) + '</div>' +
            (e.sub ? '<div class="cari-item-sub">' + esc(e.sub) + '</div>' : '') + '</span>';
        li.addEventListener('mousedown', function (ev) { ev.preventDefault(); });   // jangan hilangkan fokus
        li.addEventListener('click', function () { terapkan(e); });
        return li;
    }

    function render(q) {
        queryAktif = q;
        daftar.innerHTML = '';
        tampil = [];
        aktif = -1;
        var hasil = q.trim() ? cari(q) : saranKosong();

        hasil.grup.forEach(function (g) {
            var h = document.createElement('li');
            h.className = 'cari-grup';
            h.textContent = JUDUL[g.tipe];
            daftar.appendChild(h);
            g.item.forEach(function (e) {
                var li = gambarItem(e, q);
                daftar.appendChild(li);
                tampil.push({ e: e, li: li });
            });
        });

        if (!hasil.grup.length) {
            var k = document.createElement('li');
            k.className = 'cari-kosong';
            k.textContent = q.trim() ? 'Tidak ada hasil di data peta untuk “' + q.trim() + '”.' : 'Ketik untuk mencari…';
            daftar.appendChild(k);
        }
        if (hasil.terpotong) {
            var m = document.createElement('li');
            m.className = 'cari-info';
            m.textContent = '+' + hasil.terpotong + ' hasil lain — ketik lebih spesifik.';
            daftar.appendChild(m);
        }
        if (q.trim().length >= 3) {
            var o = document.createElement('li');
            o.className = 'cari-item cari-online';
            o.innerHTML = '<span class="cari-item-ikon"><i class="fas fa-globe"></i></span>' +
                '<span class="cari-item-teks"><div class="cari-item-nama">Cari “' + esc(q.trim()) + '” di OpenStreetMap</div>' +
                '<div class="cari-item-sub">Untuk tempat yang belum ada di data (butuh internet)</div></span>';
            o.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
            o.addEventListener('click', function () { cariOnline(q.trim()); });
            daftar.appendChild(o);
            tampil.push({ online: true, li: o });
        }
        buka();
    }

    function terapkan(e) {
        input.value = e.nama;
        el.classList.add('ada-teks');
        tutup();
        input.blur();
        pilih(e);
    }

    function setAktif(i) {
        if (!tampil.length) return;
        if (aktif > -1) tampil[aktif].li.classList.remove('aktif');
        aktif = (i + tampil.length) % tampil.length;
        var li = tampil[aktif].li;
        li.classList.add('aktif');
        if (li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
    }

    function hapusSemua() {
        input.value = '';
        el.classList.remove('ada-teks');
        hapusSorot();
        render('');
        input.focus();
    }

    input.addEventListener('input', function () {
        el.classList.toggle('ada-teks', !!input.value);
        render(input.value);
    });
    input.addEventListener('focus', function () { render(input.value); });
    input.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowDown') { ev.preventDefault(); setAktif(aktif + 1); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); setAktif(aktif - 1); }
        else if (ev.key === 'Enter') {
            ev.preventDefault();
            var t = tampil[aktif > -1 ? aktif : 0];
            if (!t) return;
            if (t.online) cariOnline(input.value.trim()); else terapkan(t.e);
        } else if (ev.key === 'Escape') {
            if (el.classList.contains('terbuka')) tutup(); else hapusSemua();
        }
    });
    tombolHapus.addEventListener('click', hapusSemua);
    ['mousedown', 'touchstart'].forEach(function (nama) {
        document.addEventListener(nama, function (ev) { if (!el.contains(ev.target)) tutup(); }, true);
    });

    // ---------- pencarian online (Nominatim / OpenStreetMap) ----------
    function cariOnline(q) {
        if (!q) return;
        daftar.innerHTML = '<li class="cari-info">Mencari di OpenStreetMap…</li>';
        tampil = []; aktif = -1; buka();
        var url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=id' +
            '&accept-language=id&q=' + encodeURIComponent(q);
        if (batas) {
            var b = batas.pad(0.5);
            url += '&viewbox=' + [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].join(',');
        }
        fetch(url).then(function (r) {
            if (!r.ok) throw new Error(r.status);
            return r.json();
        }).then(function (arr) {
            daftar.innerHTML = '';
            var h = document.createElement('li');
            h.className = 'cari-grup';
            h.textContent = 'Hasil OpenStreetMap';
            daftar.appendChild(h);
            if (!arr.length) {
                var k = document.createElement('li');
                k.className = 'cari-kosong';
                k.textContent = 'Tidak ditemukan di OpenStreetMap.';
                daftar.appendChild(k);
                return;
            }
            arr.forEach(function (r) {
                var bagian = String(r.display_name).split(', ');
                var e = {
                    tipe: 'osm', nama: r.name || bagian[0], sub: bagian.slice(1).join(', '),
                    jenis: 'OpenStreetMap', alamat: bagian.slice(1).join(', '),
                    latlng: L.latLng(parseFloat(r.lat), parseFloat(r.lon))
                };
                var li = gambarItem(e, '');
                daftar.appendChild(li);
                tampil.push({ e: e, li: li });
            });
        }).catch(function () {
            daftar.innerHTML = '<li class="cari-kosong">Gagal menghubungi OpenStreetMap. Periksa koneksi internet.</li>';
        });
    }

    bangunIndeks();
})();
