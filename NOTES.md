# NOTES — nonogram solver v1

## Self-test

Practice set (kit `practice/`, 10 puzzles, sizes 22×17 up to 65×69),
run locally with `MAKEFUN_INPUT_DIR=.../practice/input node main.ts`,
verified independently against every row + column clue:

- Practice set, local run (`node main.ts`, Node v24, this VM): **5/10 solved
  in 4,2 detik total** — i001 (22×17), i002 (23×20), i003 (30×24), i004
  (26×21), i006 (49×40) PASS; i005 (44×43), i007 (61×66), i008 (60×67),
  i009 (65×69), i010 (65×68) FAIL (node budget 8.000/puzzle habis —
  menaikkan ke 60.000 node tidak menyelesaikan satu pun tambahan, tapi
  menaikkan waktu ke 24 detik, jadi budget dikembalikan ke 8.000).
  Verifikasi independen tiap grid terhadap semua clue baris+kolom
  (`verify.mjs`, tidak ikut commit).
- Artinya skor practice ≈ 500.000/1.000.000 (5 puzzle × 100.000).

## v1 known limits

- Propagation re-solves all lines from scratch at every search node; the
  per-puzzle node budget (60.000) can be slow on the largest puzzles.
- Branching picks the line with the fewest placements by counting every
  unsolved line at every node — expensive; could cache or pick by fewest
  unknown cells first.
- No probing (trial assignments used only for propagation, not as a
  propagation technique); no memoisation of line results.

## v2 ideas (satu iterasi sebelum deadline 4 Des 19:00 WIB)

1. **Propagasi inkremental di search**: seed queue hanya dengan baris/kolom
   yang berubah karena branching, bukan semua baris/kolom.
2. **Pilih garis cabang lebih murah**: urutkan kandidat berdasarkan jumlah
   sel unknown dulu, hitung placement hanya untuk kandidat terbaik.
3. **Probing**: untuk tiap sel unknown, coba kedua nilai + propagasi; kalau
   satu nilai kontradiksi, sel itu forced (kuat untuk puzzle yang
   propagasi + branching biasa lambat).
4. **Cache line-solve** per (clue, pola known cells) dalam satu puzzle.
5. Turunkan/naikkan node budget per ukuran puzzle berdasarkan hasil ukur
   practice set; pastikan total < 20 detik lokal (target aman vs wall 60 dtk
   di sandbox).
