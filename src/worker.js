// رحلة إسكندرية — مستر أحمد تامر & مستر ضياء الهاشم
// Cloudflare Worker: API للتسجيل + لوحة المستر. الصفحات نفسها في فولدر public.

const TRIP_PRICE = 600;
const TEACHERS = ["ahmed", "diaa"];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const AR = "٠١٢٣٤٥٦٧٨٩", FA = "۰۱۲۳۴۵۶۷۸۹";
const toLatin = (s) =>
  String(s ?? "")
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)));

export function normPhone(s) {
  let d = toLatin(s).replace(/\D/g, "");
  if (d.startsWith("0020")) d = d.slice(4);
  if (d.length === 12 && d.startsWith("20")) d = d.slice(2);
  if (d.length === 10 && d[0] === "1") d = "0" + d;
  return d;
}
const validPhone = (d) => /^01[0125]\d{8}$/.test(d);
const clean = (s, max = 80) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

async function getSetting(env, key) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return row ? row.value : null;
}
async function isOpen(env) {
  return (await getSetting(env, "open")) !== "false";
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function checkAdmin(request, env) {
  let pass = request.headers.get("x-admin-pass") || "";
  try { pass = decodeURIComponent(pass); } catch { /* keep raw */ }
  if (!pass) return false;
  const [salt, hash] = await Promise.all([getSetting(env, "admin_salt"), getSetting(env, "admin_hash")]);
  if (!salt || !hash) return false;
  const got = await sha256Hex(salt + pass);
  let diff = got.length ^ hash.length;
  for (let i = 0; i < Math.min(got.length, hash.length); i++) diff |= got.charCodeAt(i) ^ hash.charCodeAt(i);
  if (diff !== 0) {
    await new Promise((r) => setTimeout(r, 600));
    return false;
  }
  return true;
}

async function readBody(request) {
  try { return await request.json(); } catch { return {}; }
}

const rowOut = (r) => ({
  code: r.code,
  createdAt: r.created_at,
  name: r.name,
  phone: r.phone,
  parentPhone: r.parent_phone,
  school: r.school,
  center: r.center,
  teacher: r.teacher || "",
  paid: !!r.paid,
  paidAt: r.paid_at || null,
});

async function handleApi(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;

  // ---------- للطلبة ----------
  if (path === "/api/info" && method === "GET") {
    return json({ open: await isOpen(env), price: TRIP_PRICE });
  }

  if (path === "/api/register" && method === "POST") {
    const d = await readBody(request);
    if (d.website) return json({ ok: true, code: 0 }); // spam bot
    if (!(await isOpen(env))) return json({ ok: false, error: "CLOSED" });

    const name = clean(d.name), school = clean(d.school), center = clean(d.center);
    const phone = normPhone(d.phone), parentPhone = normPhone(d.parentPhone);
    if (name.split(" ").filter(Boolean).length < 2) return json({ ok: false, error: "INVALID", message: "اكتب اسمك ثلاثي من فضلك." });
    if (!validPhone(phone)) return json({ ok: false, error: "INVALID", message: "رقم موبايل الطالب مش مظبوط." });
    if (!validPhone(parentPhone)) return json({ ok: false, error: "INVALID", message: "رقم موبايل ولي الأمر مش مظبوط." });
    if (school.length < 2 || center.length < 2) return json({ ok: false, error: "INVALID", message: "اكتب المدرسة والسنتر." });
    const teacher = String(d.teacher || "");
    if (!TEACHERS.includes(teacher)) return json({ ok: false, error: "INVALID", message: "اختار إنت تبع مستر أحمد ولا مستر ضياء." });

    try {
      const res = await env.DB.prepare(
        "INSERT INTO registrations (created_at, name, phone, parent_phone, school, center, teacher) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING code"
      ).bind(Date.now(), name, phone, parentPhone, school, center, teacher).first();
      return json({ ok: true, code: res.code });
    } catch (e) {
      if (String(e && e.message).includes("UNIQUE")) return json({ ok: false, error: "DUP" });
      throw e;
    }
  }

  // ---------- للمستر ----------
  if (path.startsWith("/api/admin/")) {
    if (!(await checkAdmin(request, env))) return json({ ok: false, error: "AUTH" }, 401);

    if (path === "/api/admin/data" && method === "GET") {
      const { results } = await env.DB.prepare("SELECT * FROM registrations ORDER BY code DESC").all();
      return json({ ok: true, rows: results.map(rowOut), price: TRIP_PRICE, open: await isOpen(env), studentUrl: url.origin + "/" });
    }

    if (path === "/api/admin/paid" && method === "POST") {
      const { code, paid } = await readBody(request);
      const at = paid ? Date.now() : null;
      const r = await env.DB.prepare("UPDATE registrations SET paid = ?, paid_at = ? WHERE code = ?")
        .bind(paid ? 1 : 0, at, Number(code)).run();
      if (!r.meta.changes) return json({ ok: false, error: "NOTFOUND" });
      return json({ ok: true, paidAt: at });
    }

    if (path === "/api/admin/delete" && method === "POST") {
      const { code } = await readBody(request);
      await env.DB.prepare("DELETE FROM registrations WHERE code = ?").bind(Number(code)).run();
      return json({ ok: true });
    }

    if (path === "/api/admin/open" && method === "POST") {
      const { open } = await readBody(request);
      await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('open', ?)").bind(open ? "true" : "false").run();
      return json({ ok: true, open: !!open });
    }
  }

  return json({ ok: false, error: "NOT_FOUND" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url);
      } catch (e) {
        console.error(e);
        return json({ ok: false, error: "SERVER" }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
