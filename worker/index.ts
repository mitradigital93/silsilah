interface Env { DB: D1Database; ASSETS: Fetcher; EDIT_PASSWORD: string; TOKEN_SECRET: string }

class HttpError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

const enc = new TextEncoder();
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
const sha = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const sign = async (env: Env, msg: string) => {
  const k = await crypto.subtle.importKey("raw", enc.encode(env.TOKEN_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg))));
};
const isAuthed = async (env: Env, req: Request) => {
  const [exp, sig] = (req.headers.get("authorization") ?? "").replace("Bearer ", "").split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return crypto.subtle.timingSafeEqual(await sha(sig), await sha(await sign(env, exp)));
};
const int = (v: unknown) => {
  if (!Number.isInteger(v)) throw new HttpError(400, "ID tidak valid");
  return v as number;
};

// Validasi input anggota. Tanggal lahir sengaja tidak diterima (hanya tahun).
function cleanPerson(b: any) {
  const s = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const nama = s(b.nama_lengkap, 120);
  if (!nama) throw new HttpError(400, "Nama wajib diisi");
  if (b.jenis_kelamin !== "L" && b.jenis_kelamin !== "P") throw new HttpError(400, "Jenis kelamin tidak valid");
  const tahun = Number.isInteger(b.tahun_lahir) && b.tahun_lahir >= 1500 && b.tahun_lahir <= 2100 ? b.tahun_lahir : null;
  const hidup = b.status_hidup === 0 ? 0 : 1;
  const wafat = hidup === 0 && typeof b.tgl_wafat === "string" && /^\d{4}(-\d{2}-\d{2})?$/.test(b.tgl_wafat) ? b.tgl_wafat : null;
  return [nama, s(b.nama_panggilan, 60), b.jenis_kelamin, tahun, s(b.tempat_lahir, 80), hidup, wafat, s(b.catatan, 2000)];
}

const log = (env: Env, ip: string, aksi: string, tabel: string, id: number | null, before: unknown, after: unknown) =>
  env.DB.prepare("INSERT INTO audit_log (aksi,tabel,record_id,data_sebelum,data_sesudah,ip_hash) VALUES (?,?,?,?,?,?)")
    .bind(aksi, tabel, id, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, ip)
    .run();

async function api(req: Request, env: Env, u: URL): Promise<Response> {
  const m = req.method, p = u.pathname, db = env.DB;
  const ip = hex(await sha((req.headers.get("cf-connecting-ip") ?? "?") + env.TOKEN_SECRET)).slice(0, 32);

  if (m === "GET") {
    if (p === "/api/persons")
      return json((await db.prepare("SELECT id,nama_lengkap,nama_panggilan,jenis_kelamin,tahun_lahir,tempat_lahir,status_hidup,tgl_wafat,catatan FROM persons ORDER BY nama_lengkap").all()).results);
    if (p === "/api/relations") {
      const [a, b] = await db.batch([
        db.prepare("SELECT id,parent_id,child_id,jenis FROM parent_child"),
        db.prepare("SELECT id,person_a_id,person_b_id,tahun_nikah,status FROM unions"),
      ]);
      return json({ parent_child: a.results, unions: b.results });
    }
    if (p === "/api/meta") {
      const r = await db.prepare("SELECT key,value FROM app_meta").all<{ key: string; value: string }>();
      return json(Object.fromEntries(r.results.map((x) => [x.key, x.value])));
    }
    throw new HttpError(404, "Tidak ditemukan");
  }

  let body: any = {};
  if (m !== "DELETE") {
    if (Number(req.headers.get("content-length") ?? 0) > 10_000) throw new HttpError(413, "Data terlalu besar");
    body = await req.json().catch(() => { throw new HttpError(400, "JSON tidak valid"); });
  }

  if (p === "/api/auth" && m === "POST") {
    const f = await db.prepare("SELECT COUNT(*) c FROM auth_attempts WHERE ip_hash=? AND sukses=0 AND waktu > datetime('now','-10 minutes')").bind(ip).first<{ c: number }>();
    if ((f?.c ?? 0) >= 5) throw new HttpError(429, "Terlalu banyak percobaan. Coba lagi 10 menit lagi.");
    const ok = typeof body.password === "string" && crypto.subtle.timingSafeEqual(await sha(body.password), await sha(env.EDIT_PASSWORD));
    await db.prepare("INSERT INTO auth_attempts (ip_hash,sukses) VALUES (?,?)").bind(ip, ok ? 1 : 0).run();
    if (!ok) throw new HttpError(401, "Password salah");
    const exp = Date.now() + 15 * 60_000;
    return json({ token: `${exp}.${await sign(env, String(exp))}`, exp });
  }

  // Semua aksi di bawah ini mengubah data: wajib token dari password
  if (!(await isAuthed(env, req))) throw new HttpError(401, "Password diperlukan");

  if (p === "/api/persons" && m === "POST") {
    const r = await db.prepare("INSERT INTO persons (nama_lengkap,nama_panggilan,jenis_kelamin,tahun_lahir,tempat_lahir,status_hidup,tgl_wafat,catatan) VALUES (?,?,?,?,?,?,?,?)").bind(...cleanPerson(body)).run();
    await log(env, ip, "create", "persons", r.meta.last_row_id, null, body);
    return json({ id: r.meta.last_row_id }, 201);
  }

  if (p === "/api/parent-child" && m === "POST") {
    const parent = int(body.parent_id), child = int(body.child_id);
    if (parent === child) throw new HttpError(400, "Tidak valid");
    const loop = await db.prepare("WITH RECURSIVE d(id) AS (SELECT ? UNION SELECT pc.child_id FROM parent_child pc JOIN d ON pc.parent_id=d.id) SELECT 1 FROM d WHERE id=?").bind(child, parent).first();
    if (loop) throw new HttpError(400, "Hubungan ini membentuk lingkaran silsilah");
    const r = await db.prepare("INSERT INTO parent_child (parent_id,child_id) VALUES (?,?)").bind(parent, child).run()
      .catch(() => { throw new HttpError(400, "Hubungan sudah ada atau anak sudah punya 2 orang tua"); });
    await log(env, ip, "create", "parent_child", r.meta.last_row_id, null, { parent, child });
    return json({ id: r.meta.last_row_id }, 201);
  }

  if (p === "/api/unions" && m === "POST") {
    const a = int(body.person_a_id), b = int(body.person_b_id);
    if (a === b) throw new HttpError(400, "Tidak valid");
    const r = await db.prepare("INSERT INTO unions (person_a_id,person_b_id) VALUES (?,?)").bind(Math.min(a, b), Math.max(a, b)).run()
      .catch(() => { throw new HttpError(400, "Pasangan sudah ada atau data tidak valid"); });
    await log(env, ip, "create", "unions", r.meta.last_row_id, null, { a, b });
    return json({ id: r.meta.last_row_id }, 201);
  }

  const x = p.match(/^\/api\/(persons|parent-child|unions)\/(\d+)$/);
  if (x) {
    const table = x[1] === "parent-child" ? "parent_child" : x[1]; // daftar putih dari regex
    const rid = Number(x[2]);
    const before = await db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(rid).first();
    if (!before) throw new HttpError(404, "Data tidak ditemukan");
    if (m === "PUT" && table === "persons") {
      await db.prepare("UPDATE persons SET nama_lengkap=?,nama_panggilan=?,jenis_kelamin=?,tahun_lahir=?,tempat_lahir=?,status_hidup=?,tgl_wafat=?,catatan=?,updated_at=datetime('now') WHERE id=?").bind(...cleanPerson(body), rid).run();
      await log(env, ip, "update", table, rid, before, body);
      return json({ ok: true });
    }
    if (m === "DELETE") {
      await db.prepare(`DELETE FROM ${table} WHERE id=?`).bind(rid).run();
      await log(env, ip, "delete", table, rid, before, null);
      return json({ ok: true });
    }
  }
  throw new HttpError(404, "Tidak ditemukan");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (!u.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, u);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Terjadi kesalahan server" }, 500);
    }
  },
};
