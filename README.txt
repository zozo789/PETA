# README – Standalone qgis2web Export

This export is completely "self-contained".

To view the map, simply open "index.html" by double-clicking it.
No web server or additional software is required.

The map works because all the required JavaScript libraries are included
in the export. The application loads the GeoJSON layer data and their styles
directly from the local files.

## Publishing on a Website

If you upload the entire folder to a web server, the map will work 
immediately by opening the "index.html" file.

Example:

"https://www.example.com/my-map/index.html"


## Catatan optimasi performa (versi ringan)

- Layer bangunan (30 ribu poligon) kini memakai js/bangunan-layer.js: digambar per-tile di canvas,
  data dimuat saat dibutuhkan (zoom >= 15) / di waktu senggang. Data: 17,8 MB -> 1,15 MB.
- js/labels.js: hitung ulang label digabung (sebelumnya bisa ribuan kali per zoom).
- Jika export ulang dari QGIS, jalankan lagi:
    python3 tools/optimasi_bangunan.py <file_export_asli.js> data/Bangunanperkelurahan_84.js
  lalu pastikan index.html tetap memakai L.BangunanLayer (bukan L.geoJson) untuk layer bangunan.
- Atribut bangunan (nama, sumber, dll.) tidak ikut disimpan karena layer tidak interaktif.

- Popup hover tidak lagi menggeser peta (autoPan dimatikan), dan selama popup hasil pencarian
  masih terbuka, hover tidak menimpanya. Tutup popup (tombol x) atau hapus pencarian untuk
  mengaktifkan popup hover lagi.
