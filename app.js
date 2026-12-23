// Studio desk: All work
// Built around three morning questions:
//   1. What is already overdue, and who owns it?        -> "Overdue" panel
//   2. What is blocked, and who do I follow up with?    -> "Blocked" panel
//   3. What is due today that still needs action?       -> "Due today" panel
// Four fixed-size tiles (Overdue, Blocked, Due today, Coming up) act as tabs for one table,
// so the page looks the same whether a queue has 3 jobs or 300. Each job is in exactly one queue.

const STATUS_LABELS = {
  todo: "To do",
  in_progress: "In progress",
  client_review: "Client review",
  blocked: "Blocked",
  done: "Done",
};
const PRIORITY_ORDER = { urgent: 0, high: 1, normal: 2, low: 3 };
const PRIORITY_LABEL = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WD_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86400000;
const PAGE_SIZE = 15; // rows per page in the table
// One hue per person (in the order they appear in people-and-clients.json).
const OWNER_HUES = [0, 35, 95, 215, 255, 290, 330];
// Section highlight colours. "danger" is reserved for overdue work.
const CLIENT_TONES = ["accent", "success", "urgent", "warning", "todo"];
const STATUS_TONES = { todo: "todo", in_progress: "success", client_review: "accent", blocked: "warning", done: "muted" };

const state = {
  today: null, // Date at local midnight
  raw: null, // items exactly as loaded from data/
  overloaded: null, // cached 5x dataset
  items: [], // current dataset (normal / empty / 5x)
  people: {},
  clients: [],
  filters: { q: "", status: new Set(), client: "all", owner: "all", priority: "all", hideDone: true },
  groupBy: "due",
  mode: "normal",
  tab: "overdue",
  tabChosen: false, // until a tile is clicked, the first non-empty queue is shown
  page: 1,
  sig: "", // filter signature, so paging resets whenever the view changes
};

const TABS = [
  { key: "all", tone: "urgent", label: "All" },
  { key: "overdue", tone: "danger", label: "Overdue", who: "Owners" },
  { key: "blocked", tone: "warning", label: "Blocked", who: "Follow up" },
  { key: "today", tone: "accent", label: "Due today", who: "Owners" },
  { key: "upcoming", tone: "success", label: "Coming up" },
];

/* ---------- helpers ---------- */
const $ = (sel, el = document) => el.querySelector(sel);

function parseISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addDays(d, n) {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + n);
  return copy;
}
const fmtDate = (d) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
const shortDate = (d) => `${WD[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
const longDate = (d) => `${WD_FULL[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
// deterministic PRNG so the 5x dataset is stable between reloads
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function ownerTitle(initials) {
  const p = state.people[initials];
  return p ? `${p.name}, ${p.role}` : initials;
}
const firstName = (initials) => state.people[initials]?.name.split(" ")[0] ?? initials;

/* ---------- derived per-item facts ---------- */
function enrich(item) {
  const due = parseISO(item.due);
  const diff = Math.round((due - state.today) / DAY_MS); // days until due
  const done = item.status === "done";
  return { ...item, dueDate: due, diff, done, overdue: !done && diff < 0 };
}
const lateDays = (e) => (e.overdue ? -e.diff : 0);

const byPriority = (a, b) =>
  PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.diff - b.diff || a.id.localeCompare(b.id, undefined, { numeric: true });
const byLateness = (a, b) => lateDays(b) - lateDays(a) || byPriority(a, b);

// Splits the (filtered) open work into the three answer panels plus "everything else".
// Priority of placement: overdue, then blocked, then due today, so no job appears twice.
function partition(list) {
  const open = list.filter((e) => !e.done);
  const overdue = open.filter((e) => e.overdue).sort(byLateness);
  const blocked = open.filter((e) => !e.overdue && e.status === "blocked").sort(byPriority);
  // Client review means the ball is in the client's court, so it is not "needs action" today.
  const today = open.filter((e) => !e.overdue && e.diff === 0 && e.status !== "blocked" && e.status !== "client_review").sort(byPriority);
  const placed = new Set([...overdue, ...blocked, ...today].map((e) => e.id));
  const rest = open.filter((e) => !placed.has(e.id)).sort(byPriority);
  return {
    overdue,
    blocked,
    today,
    rest,
    done: list.filter((e) => e.done).sort((a, b) => b.diff - a.diff),
    blockedAlsoOverdue: overdue.filter((e) => e.status === "blocked").length,
    waitingToday: rest.filter((e) => e.diff === 0).length,
  };
}

function dueBucket(e) {
  const d = e.diff;
  if (d === 0) return { key: "d0", order: 0, tone: "success", title: "Due today, waiting on client" };
  if (d === 1) return { key: "d1", order: 1, tone: "success", title: "Tomorrow" };
  if (d <= 6) return { key: `d${d}`, order: d, tone: "success", title: longDate(e.dueDate) };
  if (d <= 13) return { key: "w2", order: 7, tone: "success", title: "In a week or two", note: `${shortDate(addDays(state.today, 7))} to ${shortDate(addDays(state.today, 13))}` };
  return { key: "later", order: 8, tone: "success", title: "Further out", note: `From ${shortDate(addDays(state.today, 14))}` };
}

/* ---------- filtering ---------- */
function filteredItems(includeDone = false) {
  const f = state.filters;
  const q = f.q.trim().toLowerCase();
  return state.items.filter((e) => {
    if (f.hideDone && !includeDone && e.done && !f.status.has("done")) return false;
    if (f.status.size && !f.status.has(e.status)) return false;
    if (f.client !== "all" && e.client !== f.client) return false;
    if (f.owner !== "all" && !e.owners.includes(f.owner)) return false;
    if (f.priority !== "all" && e.priority !== f.priority) return false;
    if (q) {
      const names = e.owners.map((o) => state.people[o]?.name ?? "").join(" ");
      const hay = `${e.title} ${e.client} ${e.brand} ${e.type} ${e.id} ${e.owners.join(" ")} ${names}`.toLowerCase();
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

/* ---------- dataset modes ---------- */
function buildOverloaded(baseItems) {
  const rand = mulberry32(20261120);
  const initials = Object.keys(state.people);
  const out = [];
  for (let copy = 0; copy < 5; copy++) {
    for (const item of baseItems) {
      const shift = Math.floor(rand() * 36) - 10; // -10 .. +25 days
      const owners = [...item.owners];
      if (rand() > 0.6) {
        const extra = initials[Math.floor(rand() * initials.length)];
        if (!owners.includes(extra)) owners.push(extra);
      }
      out.push({ ...item, id: `${item.id}.${copy + 1}`, due: toISO(addDays(parseISO(item.due), shift)), owners });
    }
  }
  return out;
}

function applyMode(mode) {
  state.mode = mode;
  let base = state.raw;
  if (mode === "overloaded") base = state.overloaded ??= buildOverloaded(state.raw);
  state.items = (mode === "empty" ? [] : base).map(enrich);
  state.page = 1;
  document.querySelectorAll(".demo-btn").forEach((b) => b.classList.toggle("is-on", b.dataset.demo === mode));
  renderAll();
}

/* ---------- small templates ---------- */
function personHtml(ini) {
  const hue = OWNER_HUES[Math.max(0, Object.keys(state.people).indexOf(ini)) % OWNER_HUES.length];
  const picked = state.filters.owner === ini ? " is-picked" : "";
  return `<span class="person" title="${escapeHtml(ownerTitle(ini))}"><span class="owner${picked}" style="--h:${hue}" aria-hidden="true">${escapeHtml(ini)}</span><span class="person-name">${escapeHtml(firstName(ini))}</span></span>`;
}

function dueHtml(e) {
  if (e.done) return `<span class="due"><span class="due-main">${shortDate(e.dueDate)}</span></span>`;
  if (e.overdue) {
    const n = -e.diff;
    return `<span class="due is-late"><span class="due-main"><span class="n">${n}</span> ${n === 1 ? "day" : "days"} late</span><span class="due-sub">${shortDate(e.dueDate)}</span></span>`;
  }
  const main = e.diff === 0 ? "Today" : e.diff === 1 ? "Tomorrow" : shortDate(e.dueDate);
  const sub = e.diff <= 1 ? shortDate(e.dueDate) : `in ${e.diff} days`;
  return `<span class="due"><span class="due-main">${main}</span><span class="due-sub">${sub}</span></span>`;
}

const prioHtml = (e) => `<span class="prio ${e.priority}">${PRIORITY_LABEL[e.priority]}</span>`;

/* ---------- summary tiles ---------- */
function chipHtml(ini) {
  const hue = OWNER_HUES[Math.max(0, Object.keys(state.people).indexOf(ini)) % OWNER_HUES.length];
  return `<span class="owner" style="--h:${hue}" aria-hidden="true">${escapeHtml(ini)}</span>`;
}

// People ranked by how many of these jobs they own.
function rankedOwners(items) {
  const count = new Map();
  items.forEach((e) => e.owners.forEach((o) => count.set(o, (count.get(o) || 0) + 1)));
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([o]) => o);
}

function whoHtml(items, label) {
  const owners = rankedOwners(items);
  if (!owners.length) return `<div class="scard-who"><span class="scard-who-label">No one to chase</span></div>`;
  const shown = owners.slice(0, 2);
  const extra = owners.length - shown.length;
  return `<div class="scard-who"><span class="scard-who-label">${label}</span><span class="stack">${shown.map(chipHtml).join("")}</span><span class="scard-names">${shown.map(firstName).join(", ")}${extra ? ` +${extra}` : ""}</span></div>`;
}

const upcomingSorted = (p) => [...p.rest].sort((a, b) => a.diff - b.diff || byPriority(a, b));
// "All" = every queue in order, with Done jobs last.
const allQueue = (p) => [...p.overdue, ...p.blocked, ...p.today, ...upcomingSorted(p), ...p.done];

function queueItems(parts, key) {
  if (key === "all") return allQueue(parts);
  if (key === "overdue") return parts.overdue;
  if (key === "blocked") return parts.blocked;
  if (key === "today") return parts.today;
  return upcomingSorted(parts);
}

function tabText(parts, key) {
  const items = queueItems(parts, key);
  const n = items.length;
  const jobs = (k) => `${k} ${k === 1 ? "job" : "jobs"}`;
  if (key === "all") {
    const open = n - parts.done.length;
    return { hint: "Every job, open and done", foot: `${open} open · ${parts.done.length} done`, desc: "Every job, grouped by queue. Done jobs are listed last." };
  }
  if (key === "overdue")
    return { hint: n ? `Oldest is ${lateDays(items[0])} ${lateDays(items[0]) === 1 ? "day" : "days"} late` : "Nothing overdue", desc: "Past due and not done, longest overdue first." };
  if (key === "blocked") {
    const also = parts.blockedAlsoOverdue;
    return {
      hint: n ? "Waiting on something" : "Nothing blocked",
      desc: `Follow up with the owner.${also ? ` ${jobs(also)} blocked ${also === 1 ? "is" : "are"} also overdue and listed under Overdue.` : ""}`,
    };
  }
  if (key === "today")
    return {
      hint: n ? "Still needs action" : "Nothing else today",
      desc: `Due today and still needs action.${parts.waitingToday ? ` ${jobs(parts.waitingToday)} waiting on the client ${parts.waitingToday === 1 ? "is" : "are"} under Coming up.` : ""}`,
    };
  return {
    hint: n ? `Next due ${items[0].diff === 0 ? "today" : items[0].diff === 1 ? "tomorrow" : shortDate(items[0].dueDate)}` : "Nothing scheduled",
    foot: "Sorted by due date",
    desc: "Everything else that is open, by due date.",
  };
}

function tilesFor(parts, allParts) {
  return TABS.map((t) => {
    const items = queueItems(t.key === "all" ? allParts : parts, t.key);
    return { ...t, items, ...tabText(t.key === "all" ? allParts : parts, t.key) };
  });
}

function tileHtml(t) {
  const on = state.tab === t.key;
  const who = t.who ? whoHtml(t.items, t.who) : `<div class="scard-who"><span class="scard-who-label">${escapeHtml(t.foot)}</span></div>`;
  return `<button type="button" class="scard tone-${t.tone}" data-tab="${t.key}" aria-pressed="${on}">
    <span class="scard-top"><span class="scard-num">${t.items.length}</span><span class="scard-label">${t.label}</span></span>
    <span class="scard-hint">${escapeHtml(t.hint)}</span>
    ${who}
  </button>`;
}

/* ---------- table ---------- */
function rowHtml(e) {
  return `
  <li class="row${e.done ? " is-done" : ""}">
    <div class="cell-main">
      <p class="row-title">${escapeHtml(e.title)}</p>
      <p class="row-meta"><span class="client">${escapeHtml(e.client)}</span><span>${escapeHtml(e.brand)}</span><span>${escapeHtml(e.type)}</span><span class="id">${escapeHtml(e.id)}</span></p>
    </div>
    <div class="cell-prio">${prioHtml(e)}</div>
    <div class="cell-status"><span class="badge ${e.status}">${STATUS_LABELS[e.status]}</span></div>
    <div class="cell-owners">${e.owners.map(personHtml).join("")}</div>
    <div class="cell-due">${dueHtml(e)}</div>
  </li>`;
}

const THEAD = `<div class="thead" aria-hidden="true"><span>Job</span><span>Priority</span><span>Status</span><span>Owner</span><span>Due</span></div>`;

// Sub-headings: by client / by status, by due day (Coming up), or by queue (All).
function plainGroup(e) {
  if (state.groupBy === "client")
    return { key: e.client, title: e.client, tone: CLIENT_TONES[Math.max(0, state.clients.indexOf(e.client)) % CLIENT_TONES.length] };
  return { key: e.status, title: STATUS_LABELS[e.status], tone: STATUS_TONES[e.status] };
}
function bucketGroup(e) {
  const b = dueBucket(e);
  return { key: b.key, title: b.title, tone: b.tone };
}
function queueGroup(allParts) {
  const m = new Map();
  const put = (arr, g) => arr.forEach((e) => m.set(e.id, g));
  put(allParts.overdue, { key: "overdue", title: "Overdue", tone: "danger" });
  put(allParts.blocked, { key: "blocked", title: "Blocked", tone: "warning" });
  put(allParts.today, { key: "today", title: "Due today", tone: "accent" });
  put(allParts.rest, { key: "upcoming", title: "Coming up", tone: "success" });
  put(allParts.done, { key: "done", title: "Done", tone: "muted" });
  return (e) => m.get(e.id);
}

function tableHtml(items, groupFn) {
  const total = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  state.page = Math.min(state.page, total);
  const start = (state.page - 1) * PAGE_SIZE;
  const slice = items.slice(start, start + PAGE_SIZE);

  const counts = new Map();
  if (groupFn) items.forEach((e) => counts.set(groupFn(e).key, (counts.get(groupFn(e).key) || 0) + 1));

  let last = null;
  const rows = slice
    .map((e) => {
      let head = "";
      if (groupFn) {
        const g = groupFn(e);
        if (g.key !== last) {
          head = `<li class="gh tone-${g.tone}"><span class="gh-title">${escapeHtml(g.title)}</span><span class="gh-count">${counts.get(g.key)}</span></li>`;
          last = g.key;
        }
      }
      return head + rowHtml(e);
    })
    .join("");

  const pager = $("#pager");
  if (items.length > PAGE_SIZE) {
    const end = Math.min(start + PAGE_SIZE, items.length);
    pager.hidden = false;
    pager.innerHTML = `<span>Showing ${start + 1}–${end} of ${items.length}</span>
      <div class="pager-btns"><button type="button" data-page="prev" ${state.page === 1 ? "disabled" : ""}>Previous</button><span>Page ${state.page} of ${total}</span><button type="button" data-page="next" ${state.page === total ? "disabled" : ""}>Next</button></div>`;
  } else {
    pager.hidden = true;
    pager.innerHTML = "";
  }
  return `${THEAD}<ul class="trows">${rows}</ul>`;
}

function renderGroups() {
  const list = filteredItems();
  const listAll = filteredItems(true); // the All tab also shows done jobs
  const wrap = $("#groups");
  const empty = $("#empty-state");
  const summary = $("#summary");
  const queue = $("#queue");
  const due = state.groupBy === "due";

  const showMessage = (title, body, showReset) => {
    summary.hidden = true;
    summary.innerHTML = "";
    wrap.innerHTML = "";
    $("#pager").hidden = true;
    empty.hidden = false;
    $("#empty-reset").hidden = !showReset;
    $("#empty-title").textContent = title;
    $("#empty-body").textContent = body;
  };

  if (state.items.length === 0) {
    // No data at all: show only the message, without the filter controls.
    showMessage("No work yet", "Jobs show up here once they are added to the tracker. Nothing is hiding behind a filter.", false);
    queue.classList.add("is-bare");
    return;
  }
  queue.classList.remove("is-bare");
  if ((due ? listAll : list).length === 0) {
    showMessage("No work matches these filters", "Try widening the filters, or clear them to see everything.", true);
    $("#queue-title").textContent = "All work";
    $("#queue-desc").textContent = "";
    return;
  }
  empty.hidden = true;

  // A new view (different filters, tab or grouping) starts on page 1.
  const sig = JSON.stringify([state.filters.q, [...state.filters.status], state.filters.client, state.filters.owner, state.filters.priority, state.filters.hideDone, state.groupBy, state.mode, state.tab]);
  if (sig !== state.sig) {
    state.sig = sig;
    state.page = 1;
  }

  if (due) {
    const parts = partition(list);
    const allParts = partition(listAll);
    const tiles = tilesFor(parts, allParts);
    if (!state.tabChosen || !tiles.some((t) => t.key === state.tab)) {
      state.tab = (tiles.find((t) => t.items.length && ["overdue", "blocked", "today"].includes(t.key)) ?? tiles.find((t) => t.key === "upcoming")).key;
    }
    summary.hidden = false;
    summary.style.setProperty("--tiles", tiles.length);
    summary.innerHTML = tiles.map(tileHtml).join("");
    const active = tiles.find((t) => t.key === state.tab);
    $("#queue-title").textContent = active.key === "all" ? "All jobs" : active.label;
    $("#queue-desc").textContent = active.desc;
    const groupFn = active.key === "upcoming" ? bucketGroup : active.key === "all" ? queueGroup(allParts) : null;
    wrap.innerHTML = active.items.length
      ? tableHtml(active.items, groupFn)
      : `<p class="tab-empty"><span aria-hidden="true">✓</span> ${escapeHtml(active.hint)}.</p>`;
    if (!active.items.length) $("#pager").hidden = true;
  } else {
    summary.hidden = true;
    summary.innerHTML = "";
    const order = (e) => (state.groupBy === "client" ? e.client : Object.keys(STATUS_LABELS).indexOf(e.status));
    const sorted = [...list].sort((a, b) => {
      const oa = order(a), ob = order(b);
      return (typeof oa === "number" ? oa - ob : oa.localeCompare(ob)) || byPriority(a, b);
    });
    $("#queue-title").textContent = "All work";
    $("#queue-desc").textContent = state.groupBy === "client" ? "Every job, grouped by client." : "Every job, grouped by status.";
    wrap.innerHTML = tableHtml(sorted, plainGroup);
  }
}

function renderSidebar() {
  const openByClient = {};
  for (const e of state.items) {
    if (e.done) continue;
    openByClient[e.client] = (openByClient[e.client] || 0) + 1;
  }
  const names = Object.keys(openByClient).sort();
  $("#client-links").innerHTML = names
    .map((c) => {
      const active = state.filters.client === c ? " is-active" : "";
      return `<a class="nav-link${active}" href="#" data-client="${escapeHtml(c)}">
      <span>${escapeHtml(c)}</span><span class="nav-count">${openByClient[c]}</span></a>`;
    })
    .join("");
}

function renderStatusChips() {
  $("#status-chips").innerHTML = Object.entries(STATUS_LABELS)
    .map(([key, label]) => {
      const on = state.filters.status.has(key);
      return `<button type="button" class="chip${on ? " is-on" : ""}" data-status="${key}" aria-pressed="${on}">${label}</button>`;
    })
    .join("");
}

function renderSubtitle() {
  const open = state.items.filter((e) => !e.done).length;
  const done = state.items.length - open;
  const clients = new Set(state.items.map((e) => e.client)).size;
  $("#subtitle").textContent =
    state.items.length === 0
      ? "No open work"
      : `${open} open · ${done} done · ${clients} client${clients === 1 ? "" : "s"} · today ${fmtDate(state.today)}`;
}

function renderAll() {
  renderSidebar();
  renderStatusChips();
  renderGroups();
  renderSubtitle();
}

/* ---------- events ---------- */
function onTabClick(ev) {
  const tile = ev.target.closest("[data-tab]");
  if (!tile) return;
  state.tab = tile.dataset.tab;
  state.tabChosen = true;
  renderGroups();
}

function onPageClick(ev) {
  const btn = ev.target.closest("[data-page]");
  if (!btn) return;
  state.page += btn.dataset.page === "next" ? 1 : -1;
  renderGroups();
  $("#queue").scrollIntoView({ block: "start", behavior: "smooth" });
}

// Mobile only: the sidebar opens as a drawer from the hamburger button.
function bindMenu() {
  const btn = $("#menu-btn");
  const mobile = matchMedia("(max-width: 760px)");
  const setOpen = (open) => {
    document.body.classList.toggle("nav-open", open);
    btn.setAttribute("aria-expanded", open);
    btn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    $(".main").inert = open;
  };
  const close = () => {
    if (!document.body.classList.contains("nav-open")) return;
    setOpen(false);
    btn.focus();
  };
  btn.addEventListener("click", () => setOpen(!document.body.classList.contains("nav-open")));
  $("#backdrop").addEventListener("click", close);
  $("#sidebar").addEventListener("click", (ev) => {
    if (!ev.target.closest("a")) return;
    ev.preventDefault();
    close();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") close();
  });
  mobile.addEventListener("change", () => setOpen(false));
}

function bindEvents() {
  bindMenu();
  $("#search").addEventListener("input", (ev) => {
    state.filters.q = ev.target.value;
    renderGroups();
  });

  $("#status-chips").addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-status]");
    if (!btn) return;
    const key = btn.dataset.status;
    state.filters.status.has(key) ? state.filters.status.delete(key) : state.filters.status.add(key);
    renderStatusChips();
    renderGroups();
  });

  $("#filter-client").addEventListener("change", (ev) => {
    state.filters.client = ev.target.value;
    renderSidebar();
    renderGroups();
  });
  $("#filter-owner").addEventListener("change", (ev) => {
    state.filters.owner = ev.target.value;
    renderGroups();
  });
  $("#filter-priority").addEventListener("change", (ev) => {
    state.filters.priority = ev.target.value;
    renderGroups();
  });
  $("#hide-done").addEventListener("change", (ev) => {
    state.filters.hideDone = ev.target.checked;
    renderGroups();
  });

  document.querySelector(".seg").addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-group]");
    if (!btn) return;
    state.groupBy = btn.dataset.group;
    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-on", b === btn));
    renderGroups();
  });

  $("#client-links").addEventListener("click", (ev) => {
    const link = ev.target.closest("[data-client]");
    if (!link) return;
    ev.preventDefault();
    state.filters.client = state.filters.client === link.dataset.client ? "all" : link.dataset.client;
    $("#filter-client").value = state.filters.client;
    renderSidebar();
    renderGroups();
  });

  $("#summary").addEventListener("click", onTabClick);
  $("#pager").addEventListener("click", onPageClick);

  const clearFilters = () => {
    state.filters = { q: "", status: new Set(), client: "all", owner: "all", priority: "all", hideDone: true };
    $("#search").value = "";
    $("#filter-client").value = "all";
    $("#filter-owner").value = "all";
    $("#filter-priority").value = "all";
    $("#hide-done").checked = true;
    
    if (state.raw) renderAll();
  };
  $("#clear-filters").addEventListener("click", clearFilters);
  $("#empty-reset").addEventListener("click", clearFilters);

  document.querySelector(".demo-switch").addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-demo]");
    if (!btn) return;
    applyMode(btn.dataset.demo);
  });

  const root = document.documentElement;
  $("#theme-toggle").addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch (e) {}
  });
}

// The pickers list everyone and every client from people-and-clients.json,
// so they stay the same in the Normal, Empty and 5x views.
function fillSelects(peopleData) {
  const clients = peopleData.clients.map((c) => c.name).sort();
  $("#filter-client").innerHTML =
    `<option value="all">All clients</option>` + clients.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  $("#filter-owner").innerHTML =
    `<option value="all">All owners</option>` +
    peopleData.people.map((p) => `<option value="${escapeHtml(p.initials)}">${escapeHtml(ownerTitle(p.initials))}</option>`).join("");
}

async function main() {
  bindEvents();
  try {
    const [workRes, peopleRes] = await Promise.all([fetch("data/work-items.json"), fetch("data/people-and-clients.json")]);
    if (!workRes.ok || !peopleRes.ok) throw new Error("Request failed");
    const work = await workRes.json();
    const peopleData = await peopleRes.json();
    state.people = Object.fromEntries(peopleData.people.map((p) => [p.initials, p]));
    state.today = parseISO(work.today);
    state.raw = work.items;
    state.clients = peopleData.clients.map((c) => c.name).sort();
    fillSelects(peopleData);
  } catch (err) {
    $("#subtitle").textContent = "";
    $("#empty-state").hidden = false;
    $("#empty-reset").hidden = true;
    $("#empty-title").textContent = "Couldn’t load the work data";
    $("#empty-body").textContent = "If you opened index.html directly, the browser blocks the data request. Serve the folder instead, for example with python3 -m http.server 8000.";
    return;
  }
  const s = new URLSearchParams(location.search).get("state");
  applyMode(s === "empty" || s === "overloaded" ? s : "normal");
}

main();