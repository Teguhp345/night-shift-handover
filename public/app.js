"use strict";

const $ = (id) => document.getElementById(id);
const SECTIONS = [["act", "Act now"], ["pending", "Pending"], ["fyi", "For information"]];
const STATES = {
  still_open: "Still open", newly_resolved: "Newly resolved",
  new_tonight: "New tonight", resolved_earlier: "Resolved earlier",
};
const TIMEOUT_MS = 20000;

let running = null;
let retryAction = null;

/** Builds an element. Text always goes through textContent, so HTML in a log is shown, never run. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name === "class") node.className = value;
    else if (name === "text") node.textContent = value;
    else node.setAttribute(name, value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

function showLoading(message) {
  $("status").textContent = message;
  $("error").hidden = true;
  // The previous morning is removed at once so it cannot be mistaken for the new one.
  $("result").hidden = true;
  $("result").replaceChildren();
  $("submit").disabled = true;
}

function showError(message, retry) {
  $("status").textContent = "";
  $("error-text").textContent = message;
  $("error").hidden = false;
  $("submit").disabled = false;
  retryAction = retry;
}

async function request(url, options = {}) {
  running?.abort();
  const controller = new AbortController();
  running = controller;
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const body = await response.json().catch(() => null);
    if (!response.ok || body === null) {
      const details = (body?.details ?? []).map((d) => `${d.path || "body"}: ${d.message}`).join("; ");
      const reference = body?.requestId ? ` Reference: ${body.requestId}` : "";
      throw new Error(`${body?.message ?? `The server answered ${response.status}.`}${details ? ` ${details}.` : ""}${reference}`);
    }
    return body;
  } catch (error) {
    if (timedOut) throw new Error("The server took too long to answer.");
    if (controller.signal.aborted) return null; // A newer request replaced this one.
    if (error instanceof TypeError) throw new Error("The server could not be reached.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function renderItem(item, sources) {
  const evidence = item.refs.map((id) => el("div", { class: "source" },
    el("strong", { text: id }), el("span", { class: "muted", text: `  ${sources[id]?.logged ?? ""}` }),
    el("pre", { text: sources[id]?.text || "(no description in the source)" })));
  return el("article", { class: "item" },
    el("div", { class: "head" },
      el("h3", { text: item.headline }),
      el("span", { class: "state", text: STATES[item.state] ?? item.state })),
    item.action && el("p", { class: "next", text: item.action }),
    el("p", { class: "muted", text: item.detail }),
    item.flags.length > 0 && el("ul", { class: "flags" }, ...item.flags.map((text) => el("li", { text }))),
    el("details", {}, el("summary", { text: `Original source (${item.refs.length})` }), ...evidence));
}

function render(handover) {
  const count = (p) => handover.items.filter((i) => i.priority === p).length;
  const out = [];
  for (const text of handover.warnings) out.push(el("p", { class: "warning", text }));
  if (handover.items.length === 0) {
    out.push(el("p", { text: "No items to show. This does not mean the night was clear." }));
  }
  for (const [priority, title] of SECTIONS) {
    const items = handover.items.filter((i) => i.priority === priority);
    if (items.length === 0) continue;
    out.push(el("section", { class: priority }, el("h2", { text: `${title} (${items.length})` }),
      ...items.map((i) => renderItem(i, handover.sources))));
  }
  if (handover.notShown.length > 0) {
    out.push(el("details", {}, el("summary", { text: `Entries read but not listed (${handover.notShown.length})` }),
      el("ul", {}, ...handover.notShown.map((n) => el("li", { text: `${n.id}: ${n.reason}` })))));
  }
  $("result").replaceChildren(...out);
  $("result").hidden = false;
  $("status").textContent = `Morning of ${handover.morningDate}: ${count("act")} to act on, ${count("pending")} pending, ${count("fyi")} for information.`;
  $("submit").disabled = false;
}

function markMorning() {
  for (const b of $("mornings").children) b.setAttribute("aria-pressed", String(b.textContent === $("date").value));
}

async function loadHandover() {
  const morningDate = $("date").value;
  markMorning();
  showLoading(`Preparing the handover for ${morningDate}…`);
  try {
    let feed;
    try {
      feed = JSON.parse($("events").value);
    } catch {
      throw new Error("The hotel and events data is not valid JSON.");
    }
    const handover = await request("handover", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ hotel: feed?.hotel, events: feed?.events, proseText: $("prose").value, morningDate }),
    });
    if (handover) render(handover);
  } catch (error) {
    showError(`The handover could not be loaded. ${error.message}`, loadHandover);
  }
}

async function loadSample() {
  showLoading("Loading hotel data…");
  try {
    const sample = await request("sample");
    if (!sample) return;
    $("hotel").textContent = `${sample.hotel.name} (UTC${sample.hotel.timezone}). Each shift ends at 07:00.`;
    $("events").value = JSON.stringify({ hotel: sample.hotel, events: sample.events }, null, 2);
    $("prose").value = sample.proseText;
    $("mornings").replaceChildren(...sample.mornings.map((date) => {
      const button = el("button", { type: "button", text: date, "aria-pressed": "false" });
      button.addEventListener("click", () => { $("date").value = date; loadHandover(); });
      return button;
    }));
    $("date").value = sample.mornings.at(-1);
    await loadHandover();
  } catch (error) {
    showError(`The hotel data could not be loaded. ${error.message}`, loadSample);
  }
}

$("form").addEventListener("submit", (event) => { event.preventDefault(); loadHandover(); });
$("retry").addEventListener("click", () => retryAction?.());
loadSample();
