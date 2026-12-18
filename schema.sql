-- Skema D1: Web Silsilah Keluarga
-- Versi 0.1.0 | 18 Desember 2026
-- Prinsip privasi: tidak menyimpan tanggal lahir, alamat, atau kontak.
-- Semua query dari Worker WAJIB terparameterisasi (prepare().bind()).

PRAGMA foreign_keys = ON;

-- 1. Anggota keluarga
CREATE TABLE persons (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_lengkap   TEXT NOT NULL CHECK (length(nama_lengkap) BETWEEN 1 AND 120),
  nama_panggilan TEXT CHECK (nama_panggilan IS NULL OR length(nama_panggilan) <= 60),
  jenis_kelamin  TEXT NOT NULL CHECK (jenis_kelamin IN ('L', 'P')),
  tahun_lahir    INTEGER CHECK (tahun_lahir IS NULL OR tahun_lahir BETWEEN 1500 AND 2100),
  tempat_lahir   TEXT CHECK (tempat_lahir IS NULL OR length(tempat_lahir) <= 80),
  status_hidup   INTEGER NOT NULL DEFAULT 1 CHECK (status_hidup IN (0, 1)),
  -- Hanya untuk yang sudah wafat. Format 'YYYY' atau 'YYYY-MM-DD' (untuk haul).
  tgl_wafat      TEXT CHECK (tgl_wafat IS NULL OR length(tgl_wafat) IN (4, 10)),
  foto_key       TEXT,
  catatan        TEXT CHECK (catatan IS NULL OR length(catatan) <= 2000),
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (status_hidup = 0 OR tgl_wafat IS NULL)
);
CREATE INDEX idx_persons_nama ON persons (nama_lengkap);

-- 2. Orang tua dan anak
CREATE TABLE parent_child (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER NOT NULL REFERENCES persons (id) ON DELETE CASCADE,
  child_id  INTEGER NOT NULL REFERENCES persons (id) ON DELETE CASCADE,
  jenis     TEXT NOT NULL DEFAULT 'biologis' CHECK (jenis IN ('biologis', 'angkat')),
  CHECK (parent_id <> child_id),
  UNIQUE (parent_id, child_id)
);
CREATE INDEX idx_pc_parent ON parent_child (parent_id);
CREATE INDEX idx_pc_child  ON parent_child (child_id);

-- Satu anak maksimal punya 2 orang tua
CREATE TRIGGER trg_max_two_parents
BEFORE INSERT ON parent_child
WHEN (SELECT COUNT(*) FROM parent_child WHERE child_id = NEW.child_id) >= 2
BEGIN
  SELECT RAISE(ABORT, 'Satu anak maksimal memiliki 2 orang tua');
END;

-- 3. Pasangan (simpan dengan person_a_id < person_b_id agar tidak ganda)
CREATE TABLE unions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  person_a_id INTEGER NOT NULL REFERENCES persons (id) ON DELETE CASCADE,
  person_b_id INTEGER NOT NULL REFERENCES persons (id) ON DELETE CASCADE,
  tahun_nikah INTEGER CHECK (tahun_nikah IS NULL OR tahun_nikah BETWEEN 1500 AND 2100),
  status      TEXT NOT NULL DEFAULT 'menikah' CHECK (status IN ('menikah', 'cerai', 'wafat')),
  CHECK (person_a_id < person_b_id),
  UNIQUE (person_a_id, person_b_id)
);

-- 4. Timeline dan cerita (hanya tahun, tanpa tanggal lengkap)
CREATE TABLE events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES persons (id) ON DELETE CASCADE,
  jenis     TEXT NOT NULL CHECK (jenis IN ('lahir', 'nikah', 'pindah', 'wafat', 'lainnya')),
  tahun     INTEGER NOT NULL CHECK (tahun BETWEEN 1500 AND 2100),
  judul     TEXT NOT NULL CHECK (length(judul) BETWEEN 1 AND 120),
  deskripsi TEXT CHECK (deskripsi IS NULL OR length(deskripsi) <= 2000)
);
CREATE INDEX idx_events_person ON events (person_id);

-- 5. Lokasi untuk peta (level kota; koordinat dibulatkan oleh aplikasi, bukan alamat rumah)
CREATE TABLE locations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id   INTEGER NOT NULL REFERENCES persons (id) ON DELETE CASCADE,
  label       TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  jenis       TEXT NOT NULL CHECK (jenis IN ('lahir', 'domisili')),
  lat         REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng         REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  dari_tahun  INTEGER CHECK (dari_tahun IS NULL OR dari_tahun BETWEEN 1500 AND 2100),
  sampai_tahun INTEGER CHECK (sampai_tahun IS NULL OR sampai_tahun BETWEEN 1500 AND 2100)
);
CREATE INDEX idx_locations_person ON locations (person_id);

-- 6. Galeri foto dan dokumen (file di R2)
CREATE TABLE media (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id  INTEGER NOT NULL REFERENCES persons (id) ON DELETE CASCADE,
  r2_key     TEXT NOT NULL UNIQUE,
  tipe       TEXT NOT NULL CHECK (tipe IN ('foto', 'dokumen')),
  judul      TEXT CHECK (judul IS NULL OR length(judul) <= 120),
  mime_type  TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  ukuran     INTEGER NOT NULL CHECK (ukuran BETWEEN 1 AND 5242880), -- maks 5 MB
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_media_person ON media (person_id);

-- 7. Riwayat perubahan (untuk melacak dan memulihkan data)
CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  waktu        TEXT NOT NULL DEFAULT (datetime('now')),
  aksi         TEXT NOT NULL CHECK (aksi IN ('create', 'update', 'delete')),
  tabel        TEXT NOT NULL,
  record_id    INTEGER,
  data_sebelum TEXT, -- JSON
  data_sesudah TEXT, -- JSON
  ip_hash      TEXT  -- hash IP, bukan IP asli
);
CREATE INDEX idx_audit_waktu ON audit_log (waktu);

-- 8. Pembatas percobaan password
CREATE TABLE auth_attempts (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  waktu   TEXT NOT NULL DEFAULT (datetime('now')),
  sukses  INTEGER NOT NULL CHECK (sukses IN (0, 1))
);
CREATE INDEX idx_auth_ip_waktu ON auth_attempts (ip_hash, waktu);

-- 9. Metadata aplikasi (untuk label watermark versi dan tanggal)
CREATE TABLE app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO app_meta (key, value) VALUES
  ('versi', '0.1.0'),
  ('tanggal_build', '2026-12-18');

-- Catatan: hash password TIDAK disimpan di sini. Simpan sebagai secret Cloudflare.
