export type Person = {
  id: number; nama_lengkap: string; nama_panggilan: string | null; jenis_kelamin: "L" | "P";
  tahun_lahir: number | null; tempat_lahir: string | null; status_hidup: 0 | 1;
  tgl_wafat: string | null; catatan: string | null;
};
export type PC = { id: number; parent_id: number; child_id: number; jenis: string };
export type Union = { id: number; person_a_id: number; person_b_id: number; tahun_nikah: number | null; status: string };

// Token hanya disimpan di memori (hilang saat halaman dimuat ulang)
let token = "";
export const setToken = (t: string) => { token = t; };

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch("/api" + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || "Permintaan gagal"), { status: r.status });
  return d as T;
}

export const api = {
  get: <T>(p: string) => call<T>(p),
  post: <T>(p: string, b: unknown) => call<T>(p, "POST", b),
  put: <T>(p: string, b: unknown) => call<T>(p, "PUT", b),
  del: <T>(p: string) => call<T>(p, "DELETE"),
};
