const allowed = new Set(["https://peige880-lab232.github.io", "http://127.0.0.1:5173", "http://localhost:5173"]);

function cors(request) {
  const origin = request.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": allowed.has(origin) ? origin : "https://peige880-lab232.github.io",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Group-Key",
    Vary: "Origin",
  };
}
function out(request, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control":"no-store", ...cors(request) } });
}
const uid = () => crypto.randomUUID();
const cents = n => Math.round(n*100);
const positive = n => typeof n==="number" && n>0 && n<=1e10 && cents(n)/100===n;
const validDate = s => typeof s==="string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
const version = 2;
function renderProject(p) {
  return {id:p.id,name:p.name,icon:p.icon,color:p.color,budget:p.budget,revision:p.revision,...JSON.parse(p.defaults_json)};
}
async function digest(value) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(raw)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function secret() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function names(value) {
  return Array.isArray(value) ? [...new Set(value.filter(x => typeof x === "string").map(x => x.trim()).filter(Boolean))].slice(0, 50) : [];
}
function jsonArray(value) {
  try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}
function render(row) {
  const legacyPeople = jsonArray(row.people_json);
  const payers = jsonArray(row.payers_json);
  const shares = jsonArray(row.shares_json);
  return {
    id: row.id, date: row.spent_on || new Date(row.created_at).toISOString().slice(0,10),
    revision: row.revision || 0, projectId: row.project_id || "", equal: row.split_equal == null ? !shares.length : !!row.split_equal,
    payer: row.payer, item: row.item, amount: Number(row.amount), people: legacyPeople, note: row.note,
    payments: payers.length ? payers.map(p=>({person:p.person??p.name,amount:p.amount})) : (row.payer ? [{ person: row.payer, amount: Number(row.amount) }] : []),
    splits: shares.length ? shares.map(s=>({person:s.person??s.name,percentage:s.percentage??s.percent})) : legacyPeople.map(person => ({ person, percentage: 100 / legacyPeople.length })),
  };
}
function allocations(value, groupPeople, valueKey) {
  if (!Array.isArray(value) || !value.length || value.length > groupPeople.length) return null;
  const seen = new Set();
  const result = [];
  for (const entry of value) {
    const person = typeof entry?.person === "string" ? entry.person.trim() : "";
    const amount = entry?.[valueKey];
    if (!person || seen.has(person) || !groupPeople.includes(person) || !positive(amount)) return null;
    seen.add(person);
    result.push(valueKey === "amount" ? { person, amount } : { person, percentage: amount });
  }
  return result;
}
function readSplits(body, people) {
  const shares = allocations(body.splits,people,"percentage");
  if (!shares || shares.reduce((a,s)=>a+cents(s.percentage),0)!==10000) return null;
  if (body.equal === true && shares.some(s=>Math.abs(cents(s.percentage)-10000/shares.length)>=1)) return null;
  return shares;
}
async function access(request, env, groupId) {
  const key = request.headers.get("X-Group-Key");
  return key ? env.DB.prepare("SELECT id, name, people_json FROM groups WHERE id = ? AND key_hash = ?").bind(groupId, await digest(key)).first() : null;
}
async function createShortLink(env, group, key) {
  if (!env.SHORTLINK || !env.SHORTLINK_ADMIN_TOKEN) return null;
  // A stable code lets existing groups recover their short link after a reload.
  const code = group.id.replaceAll("-", "").slice(0, 12);
  const target = `https://peige880-lab232.github.io/shared-ledger/#${new URLSearchParams({ group: group.id, key, name: group.name })}`;
  const response = await env.SHORTLINK.fetch(`https://share-ledge/api/links/${code}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Token": env.SHORTLINK_ADMIN_TOKEN }, body: JSON.stringify({ target, status: 302 }),
  });
  // Reusing an existing stable code is successful too: the short-link Worker
  // reports it as 409 after the first creation, such as on page reload.
  return response.ok || response.status === 409 ? `https://share-ledge.peige880.workers.dev/${code}` : null;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors(request) });
    const parts = new URL(request.url).pathname.split("/").filter(Boolean);
    try {
      if (request.method === "POST" && parts.join("/") === "groups") {
        const body = await request.json();
        const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
        const people = names(body.people);
        if (!name || !people.length) return out(request, { error: "請提供群組名稱與至少一位成員。" }, 400);
        const id = uid(), key = secret(), group = { id, name, people };
        await env.DB.prepare("INSERT INTO groups (id,key_hash,name,people_json,created_at) VALUES (?,?,?,?,?)").bind(id, await digest(key), name, JSON.stringify(people), new Date().toISOString()).run();
        return out(request, { version, group, key, shortUrl: await createShortLink(env, group, key).catch(()=>null) }, 201);
      }
      if (parts[0] !== "groups" || !parts[1]) return out(request, { error: "找不到服務路徑。" }, 404);
      const group = await access(request, env, parts[1]);
      if (!group) return out(request, { error: "邀請連結無效或沒有存取權。" }, 403);
      const publicGroup = { id: group.id, name: group.name, people: jsonArray(group.people_json) };
      if (request.method === "GET" && parts.length === 2) {
        const [rows, projects] = await env.DB.batch([
          env.DB.prepare("SELECT * FROM expenses WHERE group_id = ? ORDER BY created_at DESC").bind(group.id),
          env.DB.prepare("SELECT * FROM ledger_projects WHERE group_id = ? ORDER BY rowid").bind(group.id)
        ]);
        return out(request, { version, group: publicGroup, projects:projects.results.map(renderProject), expenses: rows.results.map(render), shortUrl: await createShortLink(env, publicGroup, request.headers.get("X-Group-Key")).catch(()=>null) });
      }
      const creating = request.method==="POST" && parts.length===3;
      const editing = request.method==="PUT" && parts.length===4;
      const conflict = () => out(request,{error:"這筆資料已被變更或刪除，請重新整理後再編輯。"},409);
      if ((creating || editing) && parts[2]==="projects") {
        const body = await request.json();
        const name = typeof body.name==="string" ? body.name.trim() : "";
        const splits=readSplits(body,publicGroup.people);
        const budget=body.budget??null;
        if (!name || name.length>40 || ["未分類","全部專案"].includes(name) || !splits || (budget!==null && !positive(budget)) ||
          typeof body.icon!=="string" || body.icon.length>12 || !/^#[0-9a-f]{6}$/i.test(body.color) || (editing && !Number.isInteger(body.revision))) {
          return out(request,{error:"請確認專案名稱、預算、成員及分攤比例。"},400);
        }
        const id=editing?parts[3]:uid();
        const values=[name,body.icon,body.color,budget,JSON.stringify({splits,equal:body.equal===true}),id,group.id];
        try {
          const result=editing
            ? await env.DB.prepare("UPDATE ledger_projects SET name=?,icon=?,color=?,budget=?,defaults_json=?,revision=revision+1 WHERE id=? AND group_id=? AND revision=?").bind(...values,body.revision).run()
            : await env.DB.prepare("INSERT INTO ledger_projects(name,icon,color,budget,defaults_json,id,group_id) VALUES (?,?,?,?,?,?,?)").bind(...values).run();
          if (!result.meta.changes) return conflict();
        } catch (err) {
          if (String(err).includes("UNIQUE")) return out(request,{error:"專案名稱已使用。"},409);
          throw err;
        }
        return out(request,{project:renderProject(await env.DB.prepare("SELECT * FROM ledger_projects WHERE id=? AND group_id=?").bind(id,group.id).first())},creating?201:200);
      }
      if ((creating || editing) && parts[2] === "expenses") {
        const body = await request.json();
        const item = typeof body.item === "string" ? body.item.trim().slice(0, 200) : "";
        const amount = body.amount;
        const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
        const payers = allocations(body.payments, publicGroup.people, "amount");
        const shares = readSplits(body,publicGroup.people);
        const date=body.date??new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Taipei"}).format(new Date());
        if (!item || !positive(amount) || !validDate(date) || !payers || !shares || payers.reduce((a,p)=>a+cents(p.amount),0)!==cents(amount) || (editing && !Number.isInteger(body.revision))) {
          return out(request, { error: "請確認日期、項目、付款合計及 100% 分攤比例。" }, 400);
        }
        const projectId = body.projectId||null;
        if (projectId && (typeof projectId!=="string" || !await env.DB.prepare("SELECT id FROM ledger_projects WHERE group_id=? AND id=?").bind(group.id,projectId).first())) return out(request,{error:"此帳本沒有這個專案。"},400);
        const id=editing?parts[3]:uid();
        const values=[payers[0].person,item,amount,JSON.stringify(shares.map(s=>s.person)),note,JSON.stringify(payers),JSON.stringify(shares),projectId,date,body.equal===true?1:0,id,group.id];
        const result=editing
          ? await env.DB.prepare("UPDATE expenses SET payer=?,item=?,amount=?,people_json=?,note=?,payers_json=?,shares_json=?,project_id=?,spent_on=?,split_equal=?,revision=revision+1 WHERE id=? AND group_id=? AND revision=?").bind(...values,body.revision).run()
          : await env.DB.prepare("INSERT INTO expenses(payer,item,amount,people_json,note,payers_json,shares_json,project_id,spent_on,split_equal,id,group_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(...values,new Date().toISOString()).run();
        if (!result.meta.changes) return conflict();
        const row = await env.DB.prepare("SELECT * FROM expenses WHERE id=? AND group_id=?").bind(id,group.id).first();
        return row ? out(request,{expense:render(row)},creating?201:200) : conflict();
      }
      if (request.method === "DELETE" && parts[2] === "expenses" && parts.length === 4) {
        await env.DB.prepare("DELETE FROM expenses WHERE id = ? AND group_id = ?").bind(parts[3], group.id).run();
        return out(request, { ok: true });
      }
      return out(request, { error: "找不到服務路徑。" }, 404);
    } catch (error) { return out(request, { error: "伺服器暫時無法處理此要求。" }, 500); }
  },
};
