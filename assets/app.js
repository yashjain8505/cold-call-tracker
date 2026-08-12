/* Cold Call Tracker — vanilla JS, no build step, data in localStorage. */
(function () {
"use strict";

/* ── Outcome taxonomy ──────────────────────────────────────────────── */
const OUTCOMES = [
  { id:"new",            label:"Not Called",          color:"slate"  },
  { id:"no_answer",      label:"Not Picked Up",       color:"gray",    key:"1", retry:true },
  { id:"busy",           label:"Busy / In a Meeting", color:"amber",   key:"2", retry:true, wantsFollowUp:true, defaultDays:1 },
  { id:"voicemail",      label:"Voicemail",           color:"violet",  key:"3", retry:true },
  { id:"gatekeeper",     label:"Gatekeeper",          color:"cyan",    key:"4", retry:true, wantsFollowUp:true, defaultDays:2 },
  { id:"interested",     label:"Interested",          color:"green",   key:"5", connected:true, wantsFollowUp:true, defaultDays:2, positive:true },
  { id:"follow_up",      label:"Follow Up",           color:"blue",    key:"6", connected:true, wantsFollowUp:true, defaultDays:3 },
  { id:"meeting",        label:"Meeting Booked",      color:"emerald", key:"7", connected:true, wantsFollowUp:true, defaultDays:3, positive:true },
  { id:"not_interested", label:"Not Interested",      color:"red",     key:"8", connected:true, closed:true },
  { id:"wrong_number",   label:"Wrong Number",        color:"orange",  key:"9", closed:true },
  { id:"dnc",            label:"Do Not Call",         color:"rose",    key:"0", closed:true },
];
const BY_ID = Object.fromEntries(OUTCOMES.map(o => [o.id, o]));
const outcome = id => BY_ID[id] || BY_ID.new;
const tagStyle = id => `--tag-bg:var(--c-${outcome(id).color}-bg);--tag-fg:var(--c-${outcome(id).color})`;

/* ── Storage ───────────────────────────────────────────────────────── */
const KEY = "coldcall.tracker.v1";
let state = { leads: [], ui: { theme: "light", rep: "" } };

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state.leads = Array.isArray(parsed.leads) ? parsed.leads.map(normalizeLead) : [];
      state.ui = Object.assign(state.ui, parsed.ui || {});
    }
  } catch (e) { console.warn("Could not read saved data", e); }
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast("Storage full — export a backup"); }
  }, 120);
}

/* ── Utils ─────────────────────────────────────────────────────────── */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const nowISO = () => new Date().toISOString();

function normalizeLead(l) {
  return {
    id: l.id || uid(),
    name: l.name || "", company: l.company || "", title: l.title || "",
    phone: l.phone || "", email: l.email || "", city: l.city || "",
    source: l.source || "", owner: l.owner || "",
    outcome: BY_ID[l.outcome] ? l.outcome : "new",
    notes: l.notes || "", followUpAt: l.followUpAt || "",
    createdAt: l.createdAt || nowISO(), updatedAt: l.updatedAt || l.createdAt || nowISO(),
    history: Array.isArray(l.history) ? l.history : [],
  };
}

function fmtDate(v, withTime) {
  if (!v) return "";
  const d = new Date(v);
  if (isNaN(d)) return String(v);
  const opts = { day: "2-digit", month: "short" };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  let s = d.toLocaleDateString(undefined, opts);
  if (withTime && (d.getHours() || d.getMinutes())) {
    s += ", " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return s;
}
function relative(v) {
  if (!v) return "";
  const diff = Date.now() - new Date(v).getTime();
  const day = 86400000;
  if (diff < 60000) return "just now";
  if (diff < 3600000) return Math.round(diff / 60000) + "m ago";
  if (diff < day) return Math.round(diff / 3600000) + "h ago";
  if (diff < 7 * day) return Math.round(diff / day) + "d ago";
  return fmtDate(v);
}
function startOfDay(d) { const x = new Date(d); x.setHours(0,0,0,0); return x; }
function localInputValue(d) {
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function inDays(days, hour) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour ?? 10, 0, 0, 0);
  return localInputValue(d);
}
function dueClass(v) {
  if (!v) return "";
  const t = new Date(v).getTime();
  if (isNaN(t)) return "";
  if (t < Date.now()) return "due";
  if (t < Date.now() + 86400000) return "due-soon";
  return "";
}
let toastTimer = null;
function toast(msg, actionLabel, onAction) {
  $$(".toast").forEach(t => t.remove());
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = esc(msg) + (actionLabel ? ` <button class="btn btn-sm" style="margin-left:8px" id="toastAct">${esc(actionLabel)}</button>` : "");
  document.body.appendChild(el);
  if (actionLabel) $("#toastAct", el).onclick = () => { el.remove(); onAction && onAction(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), actionLabel ? 7000 : 2600);
}

/* ── CSV ───────────────────────────────────────────────────────────── */
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", q = false;
  text = text.replace(/^﻿/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i+1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ""));
}
function toCSV(rows) {
  return rows.map(r => r.map(v => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(",")).join("\n");
}
function download(filename, content, mime) {
  const blob = new Blob([content], { type: (mime || "text/csv") + ";charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* Map free-text status values from a spreadsheet onto our outcome ids. */
function normalizeOutcome(raw) {
  const s = String(raw || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!s) return "new";
  const has = (...ks) => ks.some(k => s.includes(k));
  if (has("donotcall", "dnc", "blacklist", "optout", "unsubscribe")) return "dnc";
  if (has("wrongnumber", "wrongno", "invalidnumber", "invalid", "incorrectnumber", "notinservice", "doesnotexist")) return "wrong_number";
  if (has("notinterested", "nointerest", "notintrested", "reject", "declin", "notrelevant", "noneed")) return "not_interested";
  if (has("meetingbooked", "meetingscheduled", "meetingfixed", "meetingset", "demobooked", "demoscheduled", "callbooked", "appointment")) return "meeting";
  if (has("inameeting", "inmeeting", "busy", "driving", "cantalk", "callmelater", "engaged")) return "busy";
  if (has("interested", "intrested", "keen", "positive", "warm", "hot")) return "interested";
  if (has("followup", "follwup", "callback", "callagain", "revert", "nurture", "reconnect")) return "follow_up";
  if (has("voicemail", "voicemsg", "answeringmachine", "vm", "leftmessage", "leftmsg")) return "voicemail";
  if (has("gatekeeper", "receptionist", "assistant", "operator", "frontdesk")) return "gatekeeper";
  if (has("notpick", "notpicked", "noanswer", "notanswer", "unanswered", "nopickup", "notresponding", "ringing", "notreachable", "switchedoff", "unreachable", "missed", "nca", "connected")) return "no_answer";
  if (has("meeting", "demo")) return "meeting";
  if (has("new", "notcalled", "pending", "tobecalled", "fresh", "open")) return "new";
  return "new";
}

const FIELDS = [
  { id:"name",       label:"Name",            hints:["name","fullname","contact","contactname","contactperson","lead","leadname","person","poc","client","customer","firstname"] },
  { id:"company",    label:"Company",         hints:["company","companyname","organisation","organization","org","account","business","firm","brand","restaurant","store","outlet"] },
  { id:"title",      label:"Title / Role",    hints:["title","designation","role","position","jobtitle"] },
  { id:"phone",      label:"Phone",           hints:["phone","phoneno","phonenumber","mobile","mobileno","number","contactnumber","contactno","tel","telephone","whatsapp","cell"] },
  { id:"email",      label:"Email",           hints:["email","emailid","mail","emailaddress"] },
  { id:"city",       label:"City / Location", hints:["city","location","region","area","state","country","address","zone"] },
  { id:"source",     label:"Source / List",   hints:["source","list","campaign","channel","batch","segment","category","industry","vertical"] },
  { id:"owner",      label:"Rep / Caller",    hints:["owner","rep","caller","assigned","assignedto","sdr","bdr","agent","calledby","executive","teammember"] },
  { id:"outcome",    label:"Outcome / Status",hints:["outcome","status","disposition","result","callstatus","callresponse","response","stage","tag","calloutcome"] },
  { id:"notes",      label:"Notes",           hints:["notes","note","remarks","remark","comment","comments","description","feedback","details","summary"] },
  { id:"followUpAt", label:"Next follow-up",  hints:["followup","followupdate","nextcall","nextcalldate","callbackdate","nextaction","nextfollowup","revertdate","nextstep"] },
  { id:"lastCallAt", label:"Last call date",  hints:["lastcall","calldate","dateofcall","calledon","date","lastcontacted","lastcontact","timestamp"] },
];
function guessField(header) {
  const h = String(header || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!h) return "";
  for (const f of FIELDS) if (f.hints.includes(h)) return f.id;
  for (const f of FIELDS) if (f.hints.some(x => h.includes(x) || x.includes(h))) return f.id;
  return "";
}

/* ── Filters + derived data ────────────────────────────────────────── */
const filters = { q: "", outcomes: new Set(), owner: "", due: "", sort: "updated", dir: -1 };

const attempts = l => l.history.length;
const lastCall = l => (l.history.length ? l.history[l.history.length - 1].at : "");
const latestNote = l => {
  for (let i = l.history.length - 1; i >= 0; i--) if (l.history[i].note) return l.history[i].note;
  return l.notes || "";
};

function matchesDue(l) {
  if (!filters.due) return true;
  if (filters.due === "none") return !l.followUpAt;
  if (!l.followUpAt) return false;
  const t = new Date(l.followUpAt).getTime();
  if (isNaN(t)) return false;
  const today = startOfDay(new Date()).getTime();
  if (filters.due === "overdue") return t < Date.now();
  if (filters.due === "today")   return t >= today && t < today + 86400000;
  if (filters.due === "week")    return t < today + 7 * 86400000;
  return true;
}
function visibleLeads() {
  const q = filters.q.trim().toLowerCase();
  let out = state.leads.filter(l => {
    if (filters.outcomes.size && !filters.outcomes.has(l.outcome)) return false;
    if (filters.owner && l.owner !== filters.owner) return false;
    if (!matchesDue(l)) return false;
    if (q) {
      const hay = [l.name, l.company, l.title, l.phone, l.email, l.city, l.source, l.owner, l.notes,
                   ...l.history.map(h => h.note)].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const key = {
    updated:  l => new Date(l.updatedAt).getTime() || 0,
    followUp: l => (l.followUpAt ? new Date(l.followUpAt).getTime() : Infinity),
    name:     l => (l.name || "~").toLowerCase(),
    company:  l => (l.company || "~").toLowerCase(),
    attempts: l => attempts(l),
    lastCall: l => (lastCall(l) ? new Date(lastCall(l)).getTime() : 0),
  }[filters.sort];
  const dir = filters.sort === "followUp" || filters.sort === "name" || filters.sort === "company" ? 1 : filters.dir;
  out.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -dir : x > y ? dir : 0; });
  return out;
}

/* ── Rendering ─────────────────────────────────────────────────────── */
function renderKPIs() {
  const leads = state.leads;
  const todayStart = startOfDay(new Date()).getTime();
  let callsToday = 0, connects = 0, totalCalls = 0;
  for (const l of leads) for (const h of l.history) {
    totalCalls++;
    if (new Date(h.at).getTime() >= todayStart) callsToday++;
    if (outcome(h.outcome).connected) connects++;
  }
  const interested = leads.filter(l => l.outcome === "interested").length;
  const meetings   = leads.filter(l => l.outcome === "meeting").length;
  const due = leads.filter(l => l.followUpAt && new Date(l.followUpAt).getTime() <= Date.now() && !outcome(l.outcome).closed).length;
  const untouched = leads.filter(l => !l.history.length).length;
  const rate = totalCalls ? Math.round((connects / totalCalls) * 100) : 0;

  const cards = [
    { label: "Leads",        value: leads.length,  sub: untouched + " not called yet" },
    { label: "Calls today",  value: callsToday,    sub: totalCalls + " calls all time" },
    { label: "Connect rate", value: rate + "%",    sub: connects + " of " + totalCalls + " reached" },
    { label: "Interested",   value: interested,    sub: "warm leads", cls: "accent" },
    { label: "Meetings",     value: meetings,      sub: "booked", cls: "accent" },
    { label: "Follow-ups due", value: due,         sub: "needs a call today", cls: due ? "warn" : "" },
  ];
  $("#kpis").innerHTML = cards.map(c => `
    <div class="kpi ${c.cls || ""}">
      <div class="kpi-label">${esc(c.label)}</div>
      <div class="kpi-value">${esc(c.value)}</div>
      <div class="kpi-sub">${esc(c.sub)}</div>
    </div>`).join("");
}

function renderChips() {
  const counts = {};
  for (const l of state.leads) counts[l.outcome] = (counts[l.outcome] || 0) + 1;
  const chips = [`<button class="chip" data-outcome="" aria-pressed="${filters.outcomes.size === 0}">All <span class="cnt">${state.leads.length}</span></button>`];
  for (const o of OUTCOMES) {
    if (!counts[o.id] && o.id !== "new") continue;
    chips.push(`<button class="chip" data-outcome="${o.id}" aria-pressed="${filters.outcomes.has(o.id)}" style="${tagStyle(o.id)}">
      <span class="dot" style="width:7px;height:7px;border-radius:99px;background:var(--tag-fg)"></span>${esc(o.label)} <span class="cnt">${counts[o.id] || 0}</span></button>`);
  }
  $("#outcomeChips").innerHTML = chips.join("");
}

function renderOwners() {
  const owners = [...new Set(state.leads.map(l => l.owner).filter(Boolean))].sort();
  const sel = $("#filterOwner");
  const cur = sel.value;
  sel.innerHTML = `<option value="">All reps</option>` + owners.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join("");
  sel.value = owners.includes(cur) ? cur : "";
}

function quickTagSelect(l) {
  return `<select class="control" data-quicktag="${l.id}" style="height:28px;font-size:12px;max-width:150px">
    <option value="">Log call…</option>
    ${OUTCOMES.filter(o => o.id !== "new").map(o => `<option value="${o.id}">${esc(o.label)}</option>`).join("")}
  </select>`;
}

function renderTable() {
  const rows = visibleLeads();
  const body = $("#leadBody");
  $("#emptyState").hidden = state.leads.length > 0;
  if (!rows.length) {
    body.innerHTML = state.leads.length
      ? `<tr><td colspan="8" class="muted" style="padding:34px;text-align:center">No leads match these filters.</td></tr>` : "";
    return;
  }
  body.innerHTML = rows.map(l => {
    const o = outcome(l.outcome);
    const note = latestNote(l);
    return `<tr data-id="${l.id}">
      <td>
        <div class="cell-name">${esc(l.name || "—")}</div>
        <div class="cell-sub">${esc([l.company, l.title].filter(Boolean).join(" · ") || l.city || "")}</div>
      </td>
      <td class="nowrap">${l.phone ? `<a class="phone-link" href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}">${esc(l.phone)}</a>` : `<span class="muted">—</span>`}</td>
      <td><span class="tag" style="${tagStyle(l.outcome)}"><span class="dot"></span>${esc(o.label)}</span></td>
      <td class="right mono">${attempts(l) || `<span class="muted">0</span>`}</td>
      <td class="nowrap muted">${esc(relative(lastCall(l)) || "—")}</td>
      <td class="nowrap ${dueClass(l.followUpAt)}">${l.followUpAt ? esc(fmtDate(l.followUpAt, true)) : `<span class="muted">—</span>`}</td>
      <td><div class="truncate cell-sub" title="${esc(note)}">${esc(note) || `<span class="muted">—</span>`}</div></td>
      <td class="right">${quickTagSelect(l)}</td>
    </tr>`;
  }).join("");
}

function render() { renderKPIs(); renderChips(); renderOwners(); renderTable(); }

/* ── Logging a call ────────────────────────────────────────────────── */
function logCall(lead, outcomeId, note, followUpAt, at) {
  lead.history.push({ id: uid(), at: at || nowISO(), outcome: outcomeId, note: note || "", by: state.ui.rep || "" });
  lead.outcome = outcomeId;
  if (followUpAt !== undefined) lead.followUpAt = followUpAt;
  else if (outcome(outcomeId).closed) lead.followUpAt = "";
  lead.updatedAt = nowISO();
  save();
}

/* ── Drawer: lead detail ───────────────────────────────────────────── */
let openLeadId = null;
function closeLayer() { $("#layer").innerHTML = ""; openLeadId = null; document.body.style.overflow = ""; }

function openLead(id) {
  const l = state.leads.find(x => x.id === id);
  if (!l) return;
  openLeadId = id;
  document.body.style.overflow = "hidden";
  $("#layer").innerHTML = `
    <div class="scrim" data-close></div>
    <aside class="drawer" role="dialog" aria-label="Lead detail">
      <div class="drawer-head">
        <div style="flex:1">
          <h2>${esc(l.name || "Untitled lead")}</h2>
          <div class="cell-sub">${esc([l.company, l.title].filter(Boolean).join(" · ") || "—")}</div>
        </div>
        <button class="btn btn-icon btn-ghost" data-close title="Close">✕</button>
      </div>
      <div class="drawer-body">
        <div class="section">
          <h3>Log a call</h3>
          <div class="tag-picker" id="logPicker">
            ${OUTCOMES.filter(o => o.id !== "new").map(o => `
              <button class="tag-btn" data-out="${o.id}" style="${tagStyle(o.id)}" aria-pressed="false">
                <span class="dot"></span>${esc(o.label)}<kbd>${o.key}</kbd>
              </button>`).join("")}
          </div>
          <div class="field" style="margin-top:10px">
            <label for="logNote">Note</label>
            <textarea id="logNote" placeholder="What happened on the call?"></textarea>
          </div>
          <div class="field">
            <label for="logFollow">Next follow-up</label>
            <input type="datetime-local" id="logFollow" value="${esc(l.followUpAt)}">
            <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
              ${[["Tomorrow",1],["+2 days",2],["+3 days",3],["Next week",7],["+2 weeks",14]]
                .map(([lab,d]) => `<button class="btn btn-sm" data-days="${d}">${lab}</button>`).join("")}
              <button class="btn btn-sm" data-days="clear">Clear</button>
            </div>
          </div>
          <button class="btn btn-primary" id="btnLog" disabled>Save call</button>
        </div>

        <div class="section">
          <h3>Contact</h3>
          <div class="grid-2">
            <div class="field"><label>Name</label><input data-f="name" value="${esc(l.name)}"></div>
            <div class="field"><label>Company</label><input data-f="company" value="${esc(l.company)}"></div>
            <div class="field"><label>Phone</label><input data-f="phone" value="${esc(l.phone)}"></div>
            <div class="field"><label>Email</label><input data-f="email" value="${esc(l.email)}"></div>
            <div class="field"><label>Title / role</label><input data-f="title" value="${esc(l.title)}"></div>
            <div class="field"><label>City</label><input data-f="city" value="${esc(l.city)}"></div>
            <div class="field"><label>Source / list</label><input data-f="source" value="${esc(l.source)}"></div>
            <div class="field"><label>Rep</label><input data-f="owner" value="${esc(l.owner)}"></div>
          </div>
          <div class="field"><label>Background notes</label><textarea data-f="notes">${esc(l.notes)}</textarea></div>
        </div>

        <div class="section">
          <h3>Call history · ${l.history.length}</h3>
          ${l.history.length ? `<ul class="timeline">${[...l.history].reverse().map(h => `
            <li style="${tagStyle(h.outcome)}">
              <div class="t-head">
                <span class="tag" style="${tagStyle(h.outcome)}"><span class="dot"></span>${esc(outcome(h.outcome).label)}</span>
                <span class="t-time">${esc(fmtDate(h.at, true))}${h.by ? " · " + esc(h.by) : ""}</span>
                <button class="btn btn-sm btn-ghost" data-del-h="${h.id}" title="Delete entry" style="margin-left:auto">✕</button>
              </div>
              ${h.note ? `<div class="t-note">${esc(h.note)}</div>` : ""}
            </li>`).join("")}</ul>` : `<p class="muted">No calls logged yet.</p>`}
        </div>
      </div>
      <div class="drawer-foot">
        ${l.phone ? `<a class="btn btn-primary" href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}">📞 Call ${esc(l.phone)}</a>` : ""}
        <button class="btn btn-ghost" id="btnDelete" style="margin-left:auto;color:var(--c-red)">Delete lead</button>
      </div>
    </aside>`;

  let picked = null;
  const picker = $("#logPicker");
  const followInput = $("#logFollow");

  picker.onclick = e => {
    const btn = e.target.closest("[data-out]");
    if (!btn) return;
    picked = btn.dataset.out;
    $$("[data-out]", picker).forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
    $("#btnLog").disabled = false;
    const o = outcome(picked);
    if (o.wantsFollowUp && !followInput.value) followInput.value = inDays(o.defaultDays || 2);
    if (o.closed) followInput.value = "";
    const nt = $("#logNote"); if (nt) nt.focus();
  };
  $$("[data-days]").forEach(b => b.onclick = () => {
    followInput.value = b.dataset.days === "clear" ? "" : inDays(Number(b.dataset.days));
  });
  $("#btnLog").onclick = () => {
    if (!picked) return;
    logCall(l, picked, $("#logNote").value.trim(), followInput.value);
    render(); openLead(id);
    toast("Call logged · " + outcome(picked).label);
  };
  $$("[data-f]").forEach(inp => inp.onchange = () => {
    l[inp.dataset.f] = inp.value.trim();
    l.updatedAt = nowISO(); save(); render();
  });
  $$("[data-del-h]").forEach(b => b.onclick = () => {
    l.history = l.history.filter(h => h.id !== b.dataset.delH);
    const last = l.history[l.history.length - 1];
    l.outcome = last ? last.outcome : "new";
    l.updatedAt = nowISO(); save(); render(); openLead(id);
  });
  $("#btnDelete").onclick = () => {
    if (!confirm("Delete " + (l.name || "this lead") + "? This cannot be undone.")) return;
    state.leads = state.leads.filter(x => x.id !== id);
    save(); render(); closeLayer(); toast("Lead deleted");
  };
  $$("[data-close]").forEach(el => el.onclick = closeLayer);
}

/* ── Call mode ─────────────────────────────────────────────────────── */
let cm = { queue: [], idx: 0 };
function openCallMode() {
  const queue = visibleLeads().filter(l => !outcome(l.outcome).closed);
  if (!queue.length) { toast("Nothing to call in the current view"); return; }
  cm = { queue: queue.map(l => l.id), idx: 0 };
  document.body.style.overflow = "hidden";
  renderCallMode();
}
function renderCallMode() {
  const id = cm.queue[cm.idx];
  const l = state.leads.find(x => x.id === id);
  if (!l) { closeLayer(); return; }
  const pct = Math.round((cm.idx / cm.queue.length) * 100);
  $("#layer").innerHTML = `
    <div class="callmode">
      <div class="cm-head">
        <strong>Call mode</strong>
        <span class="muted mono">${cm.idx + 1} / ${cm.queue.length}</span>
        <div class="cm-progress"><span style="width:${pct}%"></span></div>
        <button class="btn btn-sm" id="cmPrev" ${cm.idx === 0 ? "disabled" : ""}>← Prev</button>
        <button class="btn btn-sm" id="cmSkip">Skip →</button>
        <button class="btn btn-sm btn-ghost" id="cmExit">Exit ✕</button>
      </div>
      <div class="cm-body">
        <div class="cm-card">
          <p class="muted mono" style="margin:0 0 4px">${esc([l.source, l.owner].filter(Boolean).join(" · "))}</p>
          <h2 class="cm-name">${esc(l.name || "Untitled lead")}</h2>
          <p class="cm-meta">${esc([l.title, l.company, l.city].filter(Boolean).join(" · ") || "—")}</p>
          ${l.phone ? `<a class="cm-phone" href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}">📞 ${esc(l.phone)}</a>` : `<p class="muted">No phone number on file</p>`}
          ${attempts(l) ? `<p class="cm-hint">Attempt #${attempts(l) + 1} · last call ${esc(relative(lastCall(l)))} · was <strong>${esc(outcome(l.outcome).label)}</strong>${latestNote(l) ? " — “" + esc(latestNote(l)) + "”" : ""}</p>` : `<p class="cm-hint">First attempt</p>`}

          <div class="cm-panel">
            <h3 style="margin:0 0 9px;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-3)">Outcome</h3>
            <div class="tag-picker" id="cmPicker">
              ${OUTCOMES.filter(o => o.id !== "new").map(o => `
                <button class="tag-btn" data-out="${o.id}" style="${tagStyle(o.id)}" aria-pressed="false">
                  <span class="dot"></span>${esc(o.label)}<kbd>${o.key}</kbd>
                </button>`).join("")}
            </div>
            <div class="grid-2" style="margin-top:12px">
              <div class="field"><label for="cmNote">Note</label><textarea id="cmNote" placeholder="Notes from the call…"></textarea></div>
              <div class="field">
                <label for="cmFollow">Next follow-up</label>
                <input type="datetime-local" id="cmFollow" value="${esc(l.followUpAt)}">
                <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
                  ${[["Tomorrow",1],["+3 days",3],["Next week",7]].map(([lab,d]) => `<button class="btn btn-sm" data-days="${d}">${lab}</button>`).join("")}
                  <button class="btn btn-sm" data-days="clear">Clear</button>
                </div>
              </div>
            </div>
            <button class="btn btn-primary" id="cmSave" disabled>Save & next →</button>
            <p class="cm-hint">Press <kbd>1</kbd>–<kbd>0</kbd> to tag · <kbd>Enter</kbd> to save & move on · <kbd>Esc</kbd> to exit</p>
          </div>
        </div>
      </div>
    </div>`;

  let picked = null;
  const follow = $("#cmFollow");
  const pick = id2 => {
    picked = id2;
    $$("#cmPicker [data-out]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.out === id2)));
    $("#cmSave").disabled = false;
    const o = outcome(id2);
    if (o.wantsFollowUp && !follow.value) follow.value = inDays(o.defaultDays || 2);
    if (o.closed) follow.value = "";
  };
  $("#cmPicker").onclick = e => { const b = e.target.closest("[data-out]"); if (b) pick(b.dataset.out); };
  $$("[data-days]").forEach(b => b.onclick = () => { follow.value = b.dataset.days === "clear" ? "" : inDays(Number(b.dataset.days)); });
  const advance = () => {
    if (cm.idx < cm.queue.length - 1) { cm.idx++; renderCallMode(); }
    else { closeLayer(); render(); toast("Queue complete — nice work"); }
  };
  $("#cmSave").onclick = () => {
    if (!picked) return;
    logCall(l, picked, $("#cmNote").value.trim(), follow.value);
    render(); advance();
  };
  $("#cmSkip").onclick = advance;
  $("#cmPrev").onclick = () => { if (cm.idx > 0) { cm.idx--; renderCallMode(); } };
  $("#cmExit").onclick = () => { closeLayer(); render(); };

  document.onkeydown = e => {
    if (!$(".callmode")) { document.onkeydown = null; return; }
    if (e.key === "Escape") { closeLayer(); render(); return; }
    const tag = e.target.tagName;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey || tag !== "TEXTAREA")) {
      if (picked) { e.preventDefault(); $("#cmSave").click(); }
      return;
    }
    if (tag === "TEXTAREA" || tag === "INPUT") return;
    const o = OUTCOMES.find(x => x.key === e.key);
    if (o) { e.preventDefault(); pick(o.id); }
  };
  cm.picked = () => picked;
}

/* ── Add lead ──────────────────────────────────────────────────────── */
function openAddLead() {
  document.body.style.overflow = "hidden";
  $("#layer").innerHTML = `
    <div class="scrim" data-close></div>
    <div class="modal" role="dialog" aria-label="Add lead">
      <div class="modal-head"><h2>New lead</h2><button class="btn btn-icon btn-ghost" data-close style="margin-left:auto">✕</button></div>
      <div class="modal-body">
        <div class="grid-2">
          <div class="field"><label>Name</label><input id="nName" autofocus></div>
          <div class="field"><label>Company</label><input id="nCompany"></div>
          <div class="field"><label>Phone</label><input id="nPhone" inputmode="tel"></div>
          <div class="field"><label>Email</label><input id="nEmail" type="email"></div>
          <div class="field"><label>Title / role</label><input id="nTitle"></div>
          <div class="field"><label>City</label><input id="nCity"></div>
          <div class="field"><label>Source / list</label><input id="nSource"></div>
          <div class="field"><label>Rep</label><input id="nOwner" value="${esc(state.ui.rep || "")}"></div>
        </div>
        <div class="field"><label>Notes</label><textarea id="nNotes"></textarea></div>
      </div>
      <div class="modal-foot"><button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="nSave">Add lead</button></div>
    </div>`;
  $$("[data-close]").forEach(el => el.onclick = closeLayer);
  $("#nSave").onclick = () => {
    const l = normalizeLead({
      name: $("#nName").value.trim(), company: $("#nCompany").value.trim(),
      phone: $("#nPhone").value.trim(), email: $("#nEmail").value.trim(),
      title: $("#nTitle").value.trim(), city: $("#nCity").value.trim(),
      source: $("#nSource").value.trim(), owner: $("#nOwner").value.trim(),
      notes: $("#nNotes").value.trim(),
    });
    if (!l.name && !l.phone && !l.company) { toast("Add at least a name, company or phone"); return; }
    state.ui.rep = l.owner;
    state.leads.unshift(l); save(); render(); closeLayer(); toast("Lead added");
  };
  setTimeout(() => { const f = $("#nName"); if (f) f.focus(); }, 30);
}

/* ── CSV import with column mapping ────────────────────────────────── */
function openImport(rows, filename) {
  const headers = rows[0].map(h => String(h).trim());
  const sample = rows.slice(1, 4);
  const guesses = headers.map(guessField);
  document.body.style.overflow = "hidden";
  $("#layer").innerHTML = `
    <div class="scrim" data-close></div>
    <div class="modal" role="dialog" aria-label="Import CSV">
      <div class="modal-head"><h2>Import ${esc(filename || "CSV")}</h2>
        <span class="muted" style="margin-left:auto">${rows.length - 1} rows</span></div>
      <div class="modal-body">
        <p class="muted" style="margin-top:0">Match your spreadsheet columns to tracker fields. Unmapped columns are appended to notes.</p>
        <div id="mapRows">
          ${headers.map((h, i) => `
            <div class="map-row">
              <div class="src"><strong>${esc(h || "(blank)")}</strong>
                <div class="muted" style="font-size:11.5px">${esc(sample.map(r => r[i]).filter(Boolean)[0] || "")}</div></div>
              <div class="arr">→</div>
              <select class="control" data-col="${i}">
                <option value="">— skip —</option>
                ${FIELDS.map(f => `<option value="${f.id}" ${guesses[i] === f.id ? "selected" : ""}>${esc(f.label)}</option>`).join("")}
              </select>
            </div>`).join("")}
        </div>
        <div class="field" style="margin-top:14px">
          <label><input type="checkbox" id="impReplace" style="width:auto;margin-right:6px">Replace existing leads (otherwise append)</label>
        </div>
        <div class="field">
          <label>Default rep for imported leads (optional)</label>
          <input id="impOwner" value="${esc(state.ui.rep || "")}">
        </div>
      </div>
      <div class="modal-foot"><button class="btn" data-close>Cancel</button>
        <button class="btn btn-primary" id="impGo">Import ${rows.length - 1} leads</button></div>
    </div>`;
  $$("[data-close]").forEach(el => el.onclick = closeLayer);
  $("#impGo").onclick = () => {
    const map = {};
    $$("[data-col]").forEach(s => { if (s.value) (map[s.value] = map[s.value] || []).push(Number(s.dataset.col)); });
    const mapped = new Set(Object.values(map).flat());
    const defOwner = $("#impOwner").value.trim();
    const imported = [];
    for (const r of rows.slice(1)) {
      const get = f => (map[f] || []).map(i => String(r[i] ?? "").trim()).filter(Boolean).join(" ");
      const extra = headers.map((h, i) => (!mapped.has(i) && String(r[i] ?? "").trim())
        ? `${h}: ${String(r[i]).trim()}` : "").filter(Boolean).join("\n");
      const outId = normalizeOutcome(get("outcome"));
      const lead = normalizeLead({
        name: get("name"), company: get("company"), title: get("title"), phone: get("phone"),
        email: get("email"), city: get("city"), source: get("source"),
        owner: get("owner") || defOwner,
        outcome: outId,
        notes: [get("notes"), extra].filter(Boolean).join("\n"),
        followUpAt: parseDateInput(get("followUpAt")),
      });
      if (!lead.name && !lead.phone && !lead.company && !lead.email) continue;
      // Seed one history entry so imported dispositions count in the stats.
      if (outId !== "new") {
        const at = parseDateInput(get("lastCallAt"));
        lead.history.push({ id: uid(), at: at ? new Date(at).toISOString() : lead.createdAt,
                            outcome: outId, note: get("notes") || "", by: lead.owner });
      }
      imported.push(lead);
    }
    if ($("#impReplace").checked) state.leads = imported;
    else state.leads = imported.concat(state.leads);
    if (defOwner) state.ui.rep = defOwner;
    save(); render(); closeLayer();
    toast(`Imported ${imported.length} leads`);
  };
}
function parseDateInput(v) {
  if (!v) return "";
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);   // dd/mm/yyyy
  if (m) {
    let [, a, b, y] = m;
    if (y.length === 2) y = "20" + y;
    const day = Number(a) > 12 ? a : a, mon = b;   // assume day-first (common outside the US)
    const d = new Date(Number(y), Number(mon) - 1, Number(day), 10, 0);
    return isNaN(d) ? "" : localInputValue(d);
  }
  const d = new Date(s);
  return isNaN(d) ? "" : localInputValue(d);
}

/* ── Export ────────────────────────────────────────────────────────── */
function exportCSV() {
  const head = ["Name","Company","Title","Phone","Email","City","Source","Rep","Outcome","Attempts",
                "Last call","Next follow-up","Latest note","Background notes","Call log"];
  const rows = [head];
  for (const l of visibleLeads()) {
    rows.push([
      l.name, l.company, l.title, l.phone, l.email, l.city, l.source, l.owner,
      outcome(l.outcome).label, attempts(l),
      lastCall(l) ? new Date(lastCall(l)).toLocaleString() : "",
      l.followUpAt ? new Date(l.followUpAt).toLocaleString() : "",
      latestNote(l), l.notes,
      l.history.map(h => `${new Date(h.at).toLocaleString()} — ${outcome(h.outcome).label}${h.note ? ": " + h.note : ""}`).join(" | "),
    ]);
  }
  const stamp = new Date().toISOString().slice(0, 10);
  download(`cold-calls-${stamp}.csv`, toCSV(rows));
  toast(`Exported ${rows.length - 1} leads`);
}

function openMenu(anchor) {
  document.body.style.overflow = "hidden";
  $("#layer").innerHTML = `
    <div class="scrim" data-close></div>
    <div class="modal" style="width:min(460px,calc(100vw - 32px))" role="dialog" aria-label="More">
      <div class="modal-head"><h2>Data &amp; settings</h2><button class="btn btn-icon btn-ghost" data-close style="margin-left:auto">✕</button></div>
      <div class="modal-body">
        <div class="field"><label>Your name (stamped on logged calls)</label><input id="setRep" value="${esc(state.ui.rep || "")}"></div>
        <div class="section" style="margin-top:16px">
          <h3>Backup</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" id="btnBackup">Download JSON backup</button>
            <button class="btn" id="btnRestore">Restore from JSON</button>
          </div>
          <p class="muted" style="font-size:12px">Everything lives in this browser's local storage. Take a backup before clearing site data or switching machines.</p>
        </div>
        <div class="section">
          <h3>Danger zone</h3>
          <button class="btn" id="btnWipe" style="color:var(--c-red)">Delete all leads</button>
        </div>
      </div>
    </div>`;
  $$("[data-close]").forEach(el => el.onclick = closeLayer);
  $("#setRep").onchange = e => { state.ui.rep = e.target.value.trim(); save(); };
  $("#btnBackup").onclick = () => {
    download(`cold-call-tracker-backup-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(state, null, 2), "application/json");
  };
  $("#btnRestore").onclick = () => $("#jsonInput").click();
  $("#btnWipe").onclick = () => {
    if (!confirm("Delete all " + state.leads.length + " leads? Export a backup first if unsure.")) return;
    state.leads = []; save(); render(); closeLayer(); toast("All leads deleted");
  };
}

/* ── Sample data ───────────────────────────────────────────────────── */
function loadSample() {
  const now = Date.now();
  const s = [
    ["Ananya Rao","Bluepeak Retail","Head of Ops","+91 98200 11223","ananya@bluepeak.in","Mumbai","Q3 outbound","interested",2,"Wants a demo for the ops team. Send pricing first.",1],
    ["Marcus Webb","Northwind Logistics","VP Sales","+1 415 555 0182","marcus@northwind.co","San Francisco","Q3 outbound","no_answer",3,"",0],
    ["Priya Nair","Kettle & Co","Founder","+91 98450 77321","priya@kettleco.in","Bengaluru","Cafe list","meeting",2,"Demo booked for Thursday 4pm.",2],
    ["Daniel Osei","Harbor Freight Partners","Ops Manager","+44 7700 900431","daniel@harborfp.uk","London","Q3 outbound","busy",1,"Was driving, asked to call back tomorrow morning.",1],
    ["Sara Lindqvist","Volt Systems","Procurement Lead","+46 70 123 4567","sara@voltsystems.se","Stockholm","Inbound recycled","follow_up",2,"Budget cycle reopens next month.",14],
    ["Tomás Rivera","Casa Verde Foods","Director","+34 600 123 456","tomas@casaverde.es","Madrid","Cafe list","not_interested",1,"Already using a competitor, locked in for a year.",0],
    ["Wei Chen","Lantern Analytics","CTO","+65 8123 4567","wei@lantern.sg","Singapore","Q3 outbound","voicemail",2,"Left a message both times.",2],
    ["Grace Mwangi","Savanna Retail Group","Head of Stores","+254 712 345 678","grace@savanna.co.ke","Nairobi","Q3 outbound","gatekeeper",1,"EA says to email first, then she'll route it.",2],
    ["Robert Klein","Pinecrest Dental","Practice Owner","+1 312 555 0147","rob@pinecrestdental.com","Chicago","Clinic list","wrong_number",1,"Number belongs to a pizza place now.",0],
    ["Fatima Haddad","Zenith Interiors","Managing Partner","+971 50 123 4567","fatima@zenith.ae","Dubai","Clinic list","new",0,"",0],
    ["Liam Byrne","Corsair Marine","Sales Head","+353 86 123 4567","liam@corsair.ie","Dublin","Q3 outbound","interested",1,"Very warm — asked for a proposal by Friday.",1],
    ["Ishita Verma","Nimbus Interiors","Owner","+91 99300 44556","ishita@nimbus.in","Delhi","Cafe list","no_answer",2,"",0],
  ];
  state.leads = s.map(([name, company, title, phone, email, city, source, out, tries, note, followDays], i) => {
    const l = normalizeLead({ name, company, title, phone, email, city, source, owner: "You" });
    for (let k = 0; k < tries; k++) {
      const isLast = k === tries - 1;
      l.history.push({
        id: uid(),
        at: new Date(now - (tries - k) * (26 + i * 7) * 3600000).toISOString(),
        outcome: isLast ? out : "no_answer",
        note: isLast ? note : "", by: "You",
      });
    }
    l.outcome = tries ? out : "new";
    if (followDays) l.followUpAt = inDays(followDays - 1);
    l.updatedAt = new Date(now - i * 3600000).toISOString();
    return l;
  });
  save(); render(); toast("Sample data loaded");
}

/* ── Wiring ────────────────────────────────────────────────────────── */
function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.ui.theme === "dark" ? "dark" : "light");
}
function init() {
  load();
  if (!state.ui.theme) state.ui.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  applyTheme();
  render();

  $("#search").oninput = e => { filters.q = e.target.value; renderTable(); };
  $("#filterOwner").onchange = e => { filters.owner = e.target.value; renderTable(); };
  $("#filterDue").onchange = e => { filters.due = e.target.value; renderTable(); };
  $("#sortBy").onchange = e => { filters.sort = e.target.value; renderTable(); };
  $("#btnClearFilters").onclick = () => {
    filters.q = ""; filters.owner = ""; filters.due = ""; filters.outcomes.clear();
    $("#search").value = ""; $("#filterOwner").value = ""; $("#filterDue").value = "";
    render();
  };
  $("#outcomeChips").onclick = e => {
    const chip = e.target.closest("[data-outcome]");
    if (!chip) return;
    const id = chip.dataset.outcome;
    if (!id) filters.outcomes.clear();
    else if (filters.outcomes.has(id)) filters.outcomes.delete(id);
    else filters.outcomes.add(id);
    renderChips(); renderTable();
  };
  $("#leadBody").onclick = e => {
    if (e.target.closest("select, a, button")) return;
    const tr = e.target.closest("tr[data-id]");
    if (tr) openLead(tr.dataset.id);
  };
  $("#leadBody").onchange = e => {
    const sel = e.target.closest("[data-quicktag]");
    if (!sel || !sel.value) return;
    const l = state.leads.find(x => x.id === sel.dataset.quicktag);
    const o = outcome(sel.value);
    const prev = { outcome: l.outcome, followUpAt: l.followUpAt, len: l.history.length };
    logCall(l, sel.value, "", o.wantsFollowUp && !l.followUpAt ? inDays(o.defaultDays || 2) : undefined);
    render();
    toast(`${l.name || "Lead"} → ${o.label}`, "Undo", () => {
      l.history.length = prev.len; l.outcome = prev.outcome; l.followUpAt = prev.followUpAt;
      save(); render();
    });
  };
  $$("thead th.sortable").forEach(th => th.onclick = () => {
    const s = th.dataset.sort;
    if (filters.sort === s) filters.dir *= -1; else { filters.sort = s; filters.dir = -1; }
    $("#sortBy").value = s; renderTable();
  });

  $("#btnAdd").onclick = openAddLead;
  $("#btnCallMode").onclick = openCallMode;
  $("#btnExport").onclick = exportCSV;
  $("#btnMenu").onclick = openMenu;
  $("#btnImport").onclick = () => $("#fileInput").click();
  $("#btnEmptyImport").onclick = () => $("#fileInput").click();
  $("#btnEmptySample").onclick = loadSample;
  $("#btnTheme").onclick = () => {
    state.ui.theme = state.ui.theme === "dark" ? "light" : "dark";
    applyTheme(); save();
  };
  $("#fileInput").onchange = e => {
    const file = e.target.files[0]; if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      const rows = parseCSV(String(fr.result));
      if (rows.length < 2) { toast("That CSV looks empty"); return; }
      openImport(rows, file.name);
    };
    fr.readAsText(file);
    e.target.value = "";
  };
  $("#jsonInput").onchange = e => {
    const file = e.target.files[0]; if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const data = JSON.parse(String(fr.result));
        if (!Array.isArray(data.leads)) throw new Error("bad file");
        state.leads = data.leads.map(normalizeLead);
        state.ui = Object.assign(state.ui, data.ui || {});
        applyTheme(); save(); render(); closeLayer(); toast("Backup restored");
      } catch (err) { toast("Could not read that backup file"); }
    };
    fr.readAsText(file);
    e.target.value = "";
  };

  document.addEventListener("keydown", e => {
    if ($(".callmode")) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    if (e.key === "Escape" && $("#layer").innerHTML) { closeLayer(); return; }
    if (typing) return;
    if (e.key === "/") { e.preventDefault(); $("#search").focus(); }
    else if (e.key.toLowerCase() === "c" && !$("#layer").innerHTML) openCallMode();
    else if (e.key.toLowerCase() === "n" && !$("#layer").innerHTML) openAddLead();
  });

  // Drag & drop a CSV anywhere onto the page.
  document.addEventListener("dragover", e => { e.preventDefault(); });
  document.addEventListener("drop", e => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (!file || !/\.csv$/i.test(file.name)) return;
    const fr = new FileReader();
    fr.onload = () => { const rows = parseCSV(String(fr.result)); if (rows.length > 1) openImport(rows, file.name); };
    fr.readAsText(file);
  });
}
document.addEventListener("DOMContentLoaded", init);
})();
