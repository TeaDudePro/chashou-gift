const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const clean = (v, max = 500) => String(v ?? "").trim().slice(0, max);
const rate = env => Math.max(0, Math.min(1, Number(env.COMMISSION_RATE ?? 0.05)));
const days = env => Math.max(1, Number(env.ATTRIBUTION_DAYS ?? 30));
const model = env => env.ATTRIBUTION_MODEL === "last" ? "last" : "first";
async function body(req) { try { return await req.json(); } catch { return {}; } }
function authorized(req, env) {
  if (!env.ADMIN_PASSWORD) return { error: "Админка не настроена: задайте ADMIN_PASSWORD в настройках Cloudflare." , status: 503 };
  const h = req.headers.get("authorization") || "";
  const m = h.match(/^Basic\s+(.+)$/i);
  if (!m) return { error: "Требуется авторизация", status: 401 };
  try {
    const decoded = atob(m[1]);
    const i = decoded.indexOf(":");
    if (decoded.slice(0, i) === (env.ADMIN_USER || "admin") && decoded.slice(i + 1) === env.ADMIN_PASSWORD) return null;
  } catch {}
  return { error: "Неверный логин или пароль", status: 401 };
}
async function adminGuard(req, env) {
  const a = authorized(req, env);
  return a ? new Response(a.error, { status: a.status, headers: a.status === 401 ? { "WWW-Authenticate": 'Basic realm="CHASHOU Admin", charset="UTF-8"' } : {} }) : null;
}
async function telegram(env, message) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: message })
    });
    return r.ok;
  } catch { return false; }
}
export async function onRequest({ request, env }) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  const db = env.DB;
  if (!db) return json({ error: "Не подключена база D1. Проверьте binding DB." }, 500);

  if (path === "/health" && method === "GET") return json({ ok: true });
  if (path === "/api/ref-click" && method === "POST") {
    const b = await body(request), code = clean(b.code, 40);
    if (!/^[a-zA-Z0-9_-]{2,40}$/.test(code)) return json({ error: "Некорректный код" }, 400);
    await db.prepare("INSERT INTO clicks(referral_code, landing_path) VALUES(?, ?)").bind(code, clean(b.path, 300)).run();
    return json({ ok: true });
  }
  if (path === "/api/orders" && method === "POST") {
    const b = await body(request);
    const name = clean(b.name, 120), contact = clean(b.contact, 160), set = clean(b.set, 40);
    const quantity = Number(b.quantity), note = clean(b.note, 1500), code = clean(b.referralCode, 40);
    const allowed = ["set1", "set2-gaiwan", "set2-thermos"];
    if (name.length < 2 || contact.length < 4 || !allowed.includes(set) || !Number.isInteger(quantity) || quantity < 1 || quantity > 50 || b.consent !== true)
      return json({ error: "Проверьте имя, контакт, набор и количество." }, 400);
    const agent = /^[a-zA-Z0-9_-]{2,40}$/.test(code)
      ? await db.prepare("SELECT * FROM agents WHERE code=? AND active=1").bind(code).first() : null;
    const created = new Date().toISOString();
    const result = await db.prepare(`INSERT INTO orders(name,contact,set_code,quantity,note,consent_at,referral_code,agent_id,commission_rate,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(name,contact,set,quantity,note,created,agent ? agent.code : "",agent ? agent.id : null,agent ? agent.rate : 0,created).run();
    const id = result.meta.last_row_id;
    const setNames = { set1: "Многогранность — 10 чаёв", "set2-gaiwan": "Ритуал / Динамика — гайвань / изипот + 8 чаёв", "set2-thermos": "Ритуал / Динамика — термос + 8 чаёв" };
    const msg = [`Новая заявка CHASHOU №${id}`,`Набор: ${setNames[set]}`,`Количество: ${quantity}`,`Имя: ${name}`,`Контакт: ${contact}`,`Агент: ${agent ? agent.name+" ("+agent.code+")" : "не указан"}`,note ? `Комментарий: ${note}` : ""].filter(Boolean).join("\n");
    const notified = await telegram(env, msg);
    return json({ ok: true, orderId: id, telegramConfigured: notified }, 201);
  }
  if (path.startsWith("/api/admin/")) {
    const denied = await adminGuard(request, env); if (denied) return denied;
    if (path === "/api/admin/summary" && method === "GET") {
      const orders = await db.prepare(`SELECT COUNT(*) total_orders,
        COALESCE(SUM(CASE WHEN status='paid' THEN total_paid ELSE 0 END),0) revenue,
        COALESCE(SUM(CASE WHEN status='paid' AND commission_paid=0 THEN commission_amount ELSE 0 END),0) payable,
        COALESCE(SUM(CASE WHEN status='paid' AND commission_paid=1 THEN commission_amount ELSE 0 END),0) paid_commissions FROM orders`).first();
      const agents = await db.prepare("SELECT COUNT(*) count FROM agents WHERE active=1").first();
      const clicks = await db.prepare("SELECT COUNT(*) count FROM clicks").first();
      return json({ orders, agents: agents.count, clicks: clicks.count, rate: rate(env), attributionDays: days(env), model: model(env) });
    }
    if (path === "/api/admin/agents" && method === "GET") {
      const r = await db.prepare(`SELECT a.*,COUNT(o.id) orders,
        COALESCE(SUM(CASE WHEN o.status='paid' THEN o.total_paid ELSE 0 END),0) revenue,
        COALESCE(SUM(CASE WHEN o.status='paid' THEN o.commission_amount ELSE 0 END),0) commission
        FROM agents a LEFT JOIN orders o ON o.agent_id=a.id GROUP BY a.id ORDER BY a.created_at DESC`).all();
      return json(r.results);
    }
    if (path === "/api/admin/agents" && method === "POST") {
      const b = await body(request), name = clean(b.name,100), contact = clean(b.contact,160);
      let code = clean(b.code,40).toLowerCase().replace(/[^a-z0-9_-]/g,"");
      if (!code) code = "agent-" + crypto.randomUUID().slice(0,6);
      if (!/^[a-z0-9_-]{2,40}$/.test(code) || name.length < 2) return json({ error: "Укажите имя и уникальный латинский код (2–40 символов)." },400);
      try {
        const r = await db.prepare("INSERT INTO agents(name,code,contact,rate) VALUES(?,?,?,?)").bind(name,code,contact,rate(env)).run();
        return json({ ok:true, id:r.meta.last_row_id, code },201);
      } catch { return json({ error:"Такой реферальный код уже существует." },409); }
    }
    let m = path.match(/^\/api\/admin\/agents\/(\d+)$/);
    if (m && method === "PATCH") {
      const b=await body(request), r=await db.prepare("UPDATE agents SET active=? WHERE id=?").bind(b.active?1:0,Number(m[1])).run();
      return json({ ok:r.meta.changes>0 });
    }
    if (path === "/api/admin/orders" && method === "GET") {
      const r=await db.prepare("SELECT o.*,a.name agent_name FROM orders o LEFT JOIN agents a ON a.id=o.agent_id ORDER BY o.id DESC LIMIT 500").all();
      return json(r.results);
    }
    m=path.match(/^\/api\/admin\/orders\/(\d+)$/);
    if (m && method === "PATCH") {
      const b=await body(request), id=Number(m[1]), status=clean(b.status,20), allowed=["new","confirmed","paid","cancelled"];
      if (!allowed.includes(status)) return json({error:"Некорректный статус"},400);
      const current=await db.prepare("SELECT * FROM orders WHERE id=?").bind(id).first();
      if (!current) return json({error:"Заказ не найден"},404);
      let total=current.total_paid, commission=current.commission_amount, paidAt=current.paid_at;
      if (status==="paid") {
        total=Number(b.totalPaid);
        if (!Number.isFinite(total)||total<0) return json({error:"Укажите корректную оплаченную сумму"},400);
        commission=Math.round(total*current.commission_rate*100)/100; paidAt=new Date().toISOString();
      }
      await db.prepare("UPDATE orders SET status=?,total_paid=?,commission_amount=?,paid_at=? WHERE id=?").bind(status,total,commission,paidAt,id).run();
      return json({ok:true,commission});
    }
    m=path.match(/^\/api\/admin\/orders\/(\d+)\/commission$/);
    if (m && method === "PATCH") {
      const b=await body(request), r=await db.prepare("UPDATE orders SET commission_paid=? WHERE id=? AND status='paid'").bind(b.paid?1:0,Number(m[1])).run();
      return json({ok:r.meta.changes>0});
    }
    if (path === "/api/admin/export.csv" && method === "GET") {
      const rows=(await db.prepare("SELECT id,created_at,name,contact,set_code,quantity,status,total_paid,referral_code,commission_rate,commission_amount,commission_paid FROM orders ORDER BY id DESC").all()).results;
      const fields=["id","created_at","name","contact","set_code","quantity","status","total_paid","referral_code","commission_rate","commission_amount","commission_paid"];
      const csv=[fields.join(";"),...rows.map(r=>fields.map(k=>'"'+String(r[k]??"").replace(/"/g,'""')+'"').join(";"))].join("\r\n");
      return new Response("\ufeff"+csv,{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="chashou-orders.csv"'}});
    }
  }
  // Все обычные страницы и изображения отдаём из Cloudflare Pages Assets.
  if (path === "/admin" || path === "/admin/") {
    const assetUrl = new URL(request.url); assetUrl.pathname = "/admin.html";
    return env.ASSETS.fetch(new Request(assetUrl, request));
  }
  return env.ASSETS.fetch(request);
}
