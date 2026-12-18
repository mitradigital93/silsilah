import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { api, setToken, type Person, type PC, type Union } from "./api";

const life = (p: Person) => `${p.tahun_lahir ?? "?"}${p.status_hidup ? "" : ` – ${p.tgl_wafat?.slice(0, 4) ?? "?"}`}`;

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

function PassDialog({ onOk, onClose }: { onOk: (t: string, exp: number) => void; onClose: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { const r = await api.post<{ token: string; exp: number }>("/auth", { password: pw }); onOk(r.token, r.exp); }
    catch (x: any) { setErr(x.message); setBusy(false); }
  };
  return (
    <Modal title="Masukkan password untuk mengubah data" onClose={onClose}>
      <form className="fg" onSubmit={go}>
        <input type="password" autoFocus autoComplete="current-password" aria-label="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row">
          <button type="button" onClick={onClose}>Batal</button>
          <button className="pri" disabled={busy || !pw}>Masuk</button>
        </div>
      </form>
    </Modal>
  );
}

function PersonForm({ init, onSave, onClose }: { init: Person | null; onSave: (b: Record<string, unknown>) => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState<Record<string, any>>(init ?? { nama_lengkap: "", nama_panggilan: "", jenis_kelamin: "L", tahun_lahir: "", tempat_lahir: "", status_hidup: 1, tgl_wafat: "", catatan: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const s = (k: string) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const v = (k: string) => f[k] ?? "";
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      await onSave({ ...f, tahun_lahir: f.tahun_lahir === "" || f.tahun_lahir == null ? null : Number(f.tahun_lahir), status_hidup: Number(f.status_hidup) });
    } catch (x: any) { setErr(x.message); setBusy(false); }
  };
  return (
    <Modal title={init ? "Edit anggota" : "Tambah anggota"} onClose={onClose}>
      <form className="fg" onSubmit={submit}>
        <label>Nama lengkap<input required maxLength={120} value={v("nama_lengkap")} onChange={s("nama_lengkap")} /></label>
        <label>Nama panggilan<input maxLength={60} value={v("nama_panggilan")} onChange={s("nama_panggilan")} /></label>
        <label>Jenis kelamin
          <select value={v("jenis_kelamin")} onChange={s("jenis_kelamin")}><option value="L">Laki-laki</option><option value="P">Perempuan</option></select>
        </label>
        <label>Tahun lahir<input type="number" min={1500} max={2100} value={v("tahun_lahir")} onChange={s("tahun_lahir")} /></label>
        <label>Tempat lahir<input maxLength={80} value={v("tempat_lahir")} onChange={s("tempat_lahir")} /></label>
        <label>Status
          <select value={v("status_hidup")} onChange={s("status_hidup")}><option value={1}>Masih hidup</option><option value={0}>Sudah wafat</option></select>
        </label>
        {Number(f.status_hidup) === 0 && (
          <label>Tanggal wafat (YYYY atau YYYY-MM-DD)<input pattern="\d{4}(-\d{2}-\d{2})?" value={v("tgl_wafat")} onChange={s("tgl_wafat")} /></label>
        )}
        <label>Catatan<textarea rows={3} maxLength={2000} value={v("catatan")} onChange={s("catatan")} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row">
          <button type="button" onClick={onClose}>Batal</button>
          <button className="pri" disabled={busy}>Simpan</button>
        </div>
      </form>
    </Modal>
  );
}

function RelAdd({ label, options, onAdd }: { label: string; options: Person[]; onAdd: (id: number) => void }) {
  const [v, setV] = useState("");
  return (
    <div className="row add">
      <select value={v} onChange={(e) => setV(e.target.value)} aria-label={label}>
        <option value="">{label}…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.nama_lengkap}</option>)}
      </select>
      <button disabled={!v} onClick={() => { onAdd(Number(v)); setV(""); }}>Tambah</button>
    </div>
  );
}

type Ctx = {
  byId: Map<number, Person>; kids: Map<number, number[]>; mates: Map<number, number[]>;
  inlaw: (id: number) => boolean; sel: number | null; pick: (id: number) => void;
};

// Buka/tutup cabang sengaja tanpa animasi: aksi yang sering dipakai harus instan.
function Node({ id, ctx, depth, path }: { id: number; ctx: Ctx; depth: number; path: number[] }) {
  const [open, setOpen] = useState(depth < 2);
  const p = ctx.byId.get(id);
  if (!p || path.includes(id)) return null;
  const mates = ctx.mates.get(id) ?? [];
  const viaMates = mates.filter(ctx.inlaw).flatMap((m) => ctx.kids.get(m) ?? []);
  const kids = [...new Set([...(ctx.kids.get(id) ?? []), ...viaMates])]
    .sort((a, b) => (ctx.byId.get(a)?.tahun_lahir ?? 9999) - (ctx.byId.get(b)?.tahun_lahir ?? 9999));
  const mateNames = mates.map((m) => ctx.byId.get(m)?.nama_lengkap).filter(Boolean).join(", ");
  return (
    <li>
      <div className="node">
        {kids.length ? (
          <button className="tog" aria-expanded={open} aria-label={open ? "Tutup cabang" : "Buka cabang"} onClick={() => setOpen(!open)}>{open ? "−" : "+"}</button>
        ) : <span className="tog" />}
        <button className={"card" + (ctx.sel === id ? " on" : "")} onClick={() => ctx.pick(id)}>
          <b>{p.nama_lengkap}</b>
          <small>{life(p)}{mateNames ? ` · & ${mateNames}` : ""}</small>
        </button>
      </div>
      {open && kids.length > 0 && (
        <ul>{kids.map((k) => <Node key={k} id={k} ctx={ctx} depth={depth + 1} path={[...path, id]} />)}</ul>
      )}
    </li>
  );
}

export default function App() {
  const [persons, setPersons] = useState<Person[]>([]);
  const [pc, setPc] = useState<PC[]>([]);
  const [un, setUn] = useState<Union[]>([]);
  const [meta, setMeta] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [authed, setAuthed] = useState(false);
  const [dlg, setDlg] = useState<"pass" | "form" | null>(null);
  const [editing, setEditing] = useState<Person | null>(null);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, r] = await Promise.all([api.get<Person[]>("/persons"), api.get<{ parent_child: PC[]; unions: Union[] }>("/relations")]);
      setPersons(p); setPc(r.parent_child); setUn(r.unions);
    } catch { setErr("Gagal memuat data"); }
    setLoaded(true);
  }, []);
  useEffect(() => { load(); api.get<Record<string, string>>("/meta").then(setMeta).catch(() => {}); }, [load]);

  const lock = () => { setToken(""); setAuthed(false); };
  const guard = async <T,>(fn: () => Promise<T>) => {
    try { return await fn(); } catch (e: any) { if (e.status === 401) lock(); throw e; }
  };
  const run = async (fn: () => Promise<unknown>) => {
    try { setErr(""); await guard(fn); await load(); } catch (e: any) { setErr(e.message); }
  };
  const save = async (b: Record<string, unknown>) => {
    await guard(async () => {
      if (editing) await api.put(`/persons/${editing.id}`, b);
      else { const r = await api.post<{ id: number }>("/persons", b); setSel(r.id); }
    });
    setDlg(null); await load();
  };

  const byId = useMemo(() => new Map(persons.map((p) => [p.id, p])), [persons]);
  const kids = useMemo(() => {
    const par = new Map<number, number[]>();
    pc.forEach((r) => par.set(r.child_id, [...(par.get(r.child_id) ?? []), r.parent_id]));
    const m = new Map<number, number[]>();
    par.forEach((ps, c) => { const k = Math.min(...ps); m.set(k, [...(m.get(k) ?? []), c]); });
    return m;
  }, [pc]);
  const mates = useMemo(() => {
    const m = new Map<number, number[]>();
    un.forEach((u) => {
      m.set(u.person_a_id, [...(m.get(u.person_a_id) ?? []), u.person_b_id]);
      m.set(u.person_b_id, [...(m.get(u.person_b_id) ?? []), u.person_a_id]);
    });
    return m;
  }, [un]);
  const hasParent = useMemo(() => new Set(pc.map((r) => r.child_id)), [pc]);
  const isRoot = (id: number) => !hasParent.has(id) && !(mates.get(id) ?? []).some((s) => hasParent.has(s) || (s < id && !hasParent.has(s)));
  const inlaw = (id: number) => !hasParent.has(id) && !isRoot(id);
  const roots = persons.filter((p) => isRoot(p.id)).map((p) => p.id);
  const ctx: Ctx = { byId, kids, mates, inlaw, sel, pick: setSel };

  const found = q.trim() ? persons.filter((p) => (p.nama_lengkap + " " + (p.nama_panggilan ?? "")).toLowerCase().includes(q.trim().toLowerCase())) : [];
  const cur = sel ? byId.get(sel) : undefined;

  const Chips = ({ items, onDel }: { items: { id: number; pid: number }[]; onDel?: (id: number) => void }) =>
    items.length ? (
      <div className="chips">
        {items.map((i) => (
          <span key={`${i.id}-${i.pid}`} className="chip">
            <button onClick={() => setSel(i.pid)}>{byId.get(i.pid)?.nama_lengkap}</button>
            {onDel && <button className="x" aria-label="Hapus hubungan" onClick={() => onDel(i.id)}>×</button>}
          </span>
        ))}
      </div>
    ) : <p className="muted">—</p>;

  let detail: ReactNode = <p className="muted">Pilih seseorang untuk melihat detailnya.</p>;
  if (cur) {
    const mom = pc.filter((r) => r.child_id === cur.id);
    const ch = pc.filter((r) => r.parent_id === cur.id);
    const sp = un.filter((r) => r.person_a_id === cur.id || r.person_b_id === cur.id);
    const sib = [...new Set(mom.flatMap((r) => pc.filter((x) => x.parent_id === r.parent_id && x.child_id !== cur.id).map((x) => x.child_id)))];
    const others = persons.filter((p) => p.id !== cur.id);
    const del = (path: string) => (id: number) => run(() => api.del(`${path}/${id}`));
    detail = (
      <>
        <h2>{cur.nama_lengkap}</h2>
        <p className="muted">
          {cur.nama_panggilan ? `“${cur.nama_panggilan}” · ` : ""}{cur.jenis_kelamin === "L" ? "Laki-laki" : "Perempuan"} · {life(cur)}{cur.tempat_lahir ? ` · ${cur.tempat_lahir}` : ""}
        </p>
        {cur.catatan && <p>{cur.catatan}</p>}
        <h3>Orang tua</h3>
        <Chips items={mom.map((r) => ({ id: r.id, pid: r.parent_id }))} onDel={authed ? del("/parent-child") : undefined} />
        {authed && mom.length < 2 && <RelAdd label="Tambah orang tua" options={others} onAdd={(id) => run(() => api.post("/parent-child", { parent_id: id, child_id: cur.id }))} />}
        <h3>Pasangan</h3>
        <Chips items={sp.map((r) => ({ id: r.id, pid: r.person_a_id === cur.id ? r.person_b_id : r.person_a_id }))} onDel={authed ? del("/unions") : undefined} />
        {authed && <RelAdd label="Tambah pasangan" options={others} onAdd={(id) => run(() => api.post("/unions", { person_a_id: cur.id, person_b_id: id }))} />}
        <h3>Anak</h3>
        <Chips items={ch.map((r) => ({ id: r.id, pid: r.child_id }))} onDel={authed ? del("/parent-child") : undefined} />
        {authed && <RelAdd label="Tambah anak" options={others} onAdd={(id) => run(() => api.post("/parent-child", { parent_id: cur.id, child_id: id }))} />}
        <h3>Saudara</h3>
        <Chips items={sib.map((id) => ({ id, pid: id }))} />
        {authed && (
          <div className="row top">
            <button onClick={() => { setEditing(cur); setDlg("form"); }}>Edit</button>
            <button onClick={() => confirm(`Hapus ${cur.nama_lengkap}? Hubungan keluarganya ikut terhapus.`) && run(async () => { await api.del(`/persons/${cur.id}`); setSel(null); })}>Hapus</button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <header>
        <h1>Silsilah Keluarga</h1>
        <div className="row">
          {authed ? (
            <>
              <button className="pri" onClick={() => { setEditing(null); setDlg("form"); }}>+ Tambah anggota</button>
              <button onClick={lock}>Kunci</button>
            </>
          ) : <button onClick={() => setDlg("pass")}>Ubah data</button>}
        </div>
      </header>
      {err && <p className="err bar" role="alert">{err}</p>}
      <main>
        <section className="panel">
          <input type="search" placeholder="Cari nama…" aria-label="Cari anggota" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="tree">
            {!loaded ? <p className="muted">Memuat…</p>
              : q.trim() ? (
                found.length ? <ul className="list">{found.map((p) => <li key={p.id}><button className="card" onClick={() => setSel(p.id)}><b>{p.nama_lengkap}</b><small>{life(p)}</small></button></li>)}</ul>
                  : <p className="muted">Tidak ditemukan.</p>
              ) : persons.length === 0 ? <p className="muted">Belum ada data. Klik “Ubah data”, lalu tambahkan anggota pertama.</p>
              : <ul>{roots.map((id) => <Node key={id} id={id} ctx={ctx} depth={0} path={[]} />)}</ul>}
          </div>
        </section>
        <aside className="panel">{detail}</aside>
      </main>
      {dlg === "pass" && <PassDialog onClose={() => setDlg(null)} onOk={(t, exp) => { setToken(t); setAuthed(true); setDlg(null); setTimeout(lock, Math.max(0, exp - Date.now())); }} />}
      {dlg === "form" && <PersonForm init={editing} onSave={save} onClose={() => setDlg(null)} />}
      <div className="wm">Created by Nursyamsi · v{meta.versi ?? "0.1.0"} · {meta.tanggal_build ?? "2026-12-18"}</div>
    </>
  );
}
