/*
  ============================================================
  APP — renders the cards, the gallery, search and the Submit form.
  ============================================================
  Cards come from Notion (see lib/notion.js).
  - Website cards: the Submit form sends suggestions to api/submit.js,
    which adds them to Notion unpublished.
  - Gallery categories (`layout: "gallery"` in config.js): images in a
    masonry layout; the Submit button becomes Upload (api/upload.js).

  Sections in this file:
    1. Setup & state
    2. Sidebar
    3. Content (All / Featured / category / search results)
    4. Cards
    5. Gallery (masonry) + image viewer
    6. Loading skeleton
    7. Submit / upload form
    8. Loading cards
    9. Helpers
   10. Start
*/

/* ---------- 1. Setup & state ---------- */

const config = window.LIBRARY_CONFIG;
const allCategories = config.groups.flatMap((g) => g.categories);

// How many cards each category shows on the "All" page before "View all"
const PREVIEW_COUNT = 8;

// Show each card's Notion "description" under its title (hidden for now)
const SHOW_DESCRIPTION = false;

// Show the loading skeleton only if cards take longer than this (ms)
const SKELETON_DELAY = 250;

const state = {
  cards: [],                                   // published cards from Notion
  loaded: false,                               // true once cards have loaded
  activeId: "all",                             // "all" or a category id
  query: "",                                   // search text
  openGroups: new Set(config.groups.filter((g) => g.open).map((g) => g.name)),
  // The locked folder (_archive): its PIN once entered, and its cards.
  // Kept in memory only, so it locks again when the page is reloaded.
  archive: { pin: "", cards: [] },
};

const $ = (sel) => document.querySelector(sel);
const nav = $("#nav");
const content = $("#content");
const sidebar = $("#sidebar");
const searchInput = $("#search");
const formDialog = $("#form-dialog");
const form = $("#submit-form");
const lightbox = $("#lightbox");

const activeCategory = () => allCategories.find((c) => c.id === state.activeId);
const isGallery = (cat) => cat?.layout === "gallery";
const isLocked = (cat) => cat?.locked === true;
const pinDialog = $("#pin-dialog");

/* ---------- 2. Sidebar ---------- */

function renderNav() {
  // Clear everything but the highlight (kept in place so it can slide)
  for (const child of [...nav.children]) if (child !== navHighlight && child !== navHover) child.remove();

  const all = navItem("All", state.activeId === "all" && !state.query);
  all.classList.add("nav-all");
  all.addEventListener("click", () => goTo("all"));
  nav.append(all);

  for (const group of config.groups) {
    const wrap = el("div", "nav-group" + (state.openGroups.has(group.name) ? " is-open" : ""));

    const header = navItem(group.name, false);
    header.setAttribute("aria-expanded", state.openGroups.has(group.name));
    header.append(icon("chevron-down", "nav-chevron"));
    header.addEventListener("click", () => {
      state.openGroups.has(group.name) ? state.openGroups.delete(group.name) : state.openGroups.add(group.name);
      wrap.classList.toggle("is-open");
      header.setAttribute("aria-expanded", wrap.classList.contains("is-open"));
      followHighlight();   // items below move while the group opens/closes
    });

    const items = el("div", "nav-group-items");
    const inner = el("div");
    for (const [i, cat] of group.categories.entries()) {
      const item = navItem(cat.name, cat.id === state.activeId && !state.query);
      item.classList.add("nav-sub");
      item.style.setProperty("--i", i);   // staggers the fade-in when the group opens
      if (isLocked(cat)) lockedNavItem(item, cat);
      else item.addEventListener("click", () => goTo(cat.id));
      inner.append(item);
    }
    items.append(inner);
    wrap.append(header, items);
    nav.append(wrap);
  }

  if (!navHighlight.isConnected) nav.prepend(navHover, navHighlight);   // hover under active
  placeHighlight();
  hoveredItem = null;   // the rows were rebuilt
}

/* ---------- Sliding highlight behind the active sidebar item ----------
   The sidebar is rebuilt on every page change, so the highlight is one
   element kept outside it: it starts where it was and slides to the new
   active item. Hidden when nothing is active (search) or the active item
   is inside a closed group. */
const navHighlight = el("div", "nav-highlight");
navHighlight.setAttribute("aria-hidden", "true");

function placeHighlight(animate = true) {
  const item = nav.querySelector(".nav-item.is-active");
  const group = item?.closest(".nav-group");
  const visible = item && (!group || group.classList.contains("is-open"));
  navHighlight.style.opacity = visible ? "1" : "0";
  if (!visible) return;

  const y = item.getBoundingClientRect().top - nav.getBoundingClientRect().top;
  const h = item.offsetHeight;
  const first = !navHighlight.style.height;
  navHighlight.classList.toggle("no-anim", !animate || first);
  navHighlight.style.transform = `translateY(${y}px)`;
  navHighlight.style.height = `${h}px`;
}

// While a group opens or closes, keep both highlights on their rows
let followUntil = 0;
function followHighlight() {
  const running = followUntil > performance.now();
  followUntil = performance.now() + 300;
  if (running) return;
  const step = () => {
    placeHighlight(false);
    if (hoveredItem) placeHover(hoveredItem, false);
    if (performance.now() < followUntil) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Hover highlight that glides after the mouse ---------- */
const navHover = el("div", "nav-hover");
navHover.setAttribute("aria-hidden", "true");
let hoveredItem = null;

function placeHover(item, animate) {
  const y = item.getBoundingClientRect().top - nav.getBoundingClientRect().top;
  navHover.classList.toggle("no-anim", !animate);
  navHover.style.transform = `translateY(${y}px)`;
  navHover.style.height = `${item.offsetHeight}px`;
}

nav.addEventListener("pointerover", (e) => {
  if (e.pointerType !== "mouse") return;   // phones/tablets: no hover
  const item = e.target.closest(".nav-item");
  if (!item || item === hoveredItem) return;
  // Coming in from outside the menu: appear on the row, then glide from there
  const entering = !navHover.classList.contains("is-on");
  placeHover(item, !entering);
  if (entering) {
    void navHover.offsetHeight;   // apply the jump before fading in
    navHover.classList.add("is-on");
  }
  hoveredItem = item;
});
nav.addEventListener("pointerleave", () => {
  navHover.classList.remove("is-on");
  hoveredItem = null;
});
window.addEventListener("resize", () => placeHighlight(false));
document.fonts?.ready.then(() => placeHighlight(false));

// A locked folder opens like a folder on a computer: one click selects it,
// a double-click (or double-tap, or Enter) opens it.
function lockedNavItem(item, cat) {
  item.classList.add("nav-locked");
  item.title = "Double-click to open";
  item.append(icon(state.archive.pin ? "lock-open" : "lock", "nav-lock"));
  let lastClick = 0;
  item.addEventListener("click", (e) => {
    const now = Date.now();
    if (e.detail === 0 || now - lastClick < 450) {   // keyboard, or the 2nd click
      lastClick = 0;
      item.classList.remove("is-selected");
      goTo(cat.id);
    } else {
      lastClick = now;
      item.classList.add("is-selected");
    }
  });
}
// Clicking anywhere else clears the "selected" look
document.addEventListener("click", (e) => {
  if (!e.target.closest(".nav-locked")) nav.querySelectorAll(".is-selected").forEach((n) => n.classList.remove("is-selected"));
});

function navItem(label, active) {
  const btn = el("button", "nav-item" + (active ? " is-active" : ""));
  btn.append(el("span", "", label));
  return btn;
}

function goTo(id) {
  closeSidebar();
  searchInput.value = "";
  state.query = "";
  if (location.hash === "#" + id) render();
  else location.hash = id;
}

// Tablet/mobile: the sidebar slides in from the menu button
function openSidebar() { sidebar.classList.add("is-open"); }
function closeSidebar() { sidebar.classList.remove("is-open"); }

// The Submit buttons say "Upload" on gallery pages
function updateCtaLabels() {
  const mode = formMode();
  const label = { upload: "Upload", archive: "Add", website: "Submit" }[mode];
  const aria = { upload: "Upload a screenshot", archive: "Add to _archive", website: "Submit a website" }[mode];
  document.querySelectorAll("[data-cta-label]").forEach((n) => (n.textContent = label));
  $(".submit-btn").setAttribute("aria-label", aria);
}

/* ---------- 3. Content ---------- */

function renderContent() {
  if (!state.loaded) return;   // the skeleton (section 6) shows while loading
  content.innerHTML = "";

  // Search results
  if (state.query) {
    const results = sortCards(state.cards.filter((c) => matches(c, state.query)));
    document.title = `Search · ${config.siteName}`;
    content.append(section(`Results for “${state.query}”`, results, {
      note: `${results.length} result${results.length === 1 ? "" : "s"}`,
      empty: { title: "No results", text: "Nothing matches your search. Try another word.", noAction: true },
    }));
    return;
  }

  // "All": Featured (cards tagged "Featured" in Notion) + a preview of every category
  if (state.activeId === "all") {
    document.title = config.siteName;
    const featured = sortCards(state.cards.filter(isFeatured));
    if (featured.length) content.append(section("Featured", featured));

    for (const cat of allCategories) {
      if (isGallery(cat)) continue;   // galleries (e.g. Screenshots) only show on their own page
      const cards = cardsFor(cat.id);
      if (!cards.length) continue;
      const more = cards.length > PREVIEW_COUNT ? cat.id : null;
      content.append(section(cat.name, cards.slice(0, PREVIEW_COUNT), { viewAll: more }));
    }

    // "More": a simple list at the very bottom (cards tagged config.moreTag)
    const more = sortCards(state.cards.filter((c) => hasTag(c, config.moreTag) && c.url));
    if (more.length) content.append(listSection(config.moreHeading, more));

    if (!state.cards.length) {
      content.append(section("All", [], { empty: { title: "Nothing here yet", text: "New finds will show up here." } }));
    }
    return;
  }

  // One category
  const cat = activeCategory();
  if (isLocked(cat)) return renderLocked(cat);
  document.title = `${cat.name} · ${config.siteName}`;
  content.append(section(cat.name, cardsFor(cat.id), {
    empty: {
      title: `Nothing in ${cat.name} yet`,
      text: isGallery(cat) ? "Uploaded screenshots will show up here." : "New finds will show up here.",
    },
    gallery: isGallery(cat),
  }));
}

// A heading + cards. Options: note, empty (message), viewAll (category id),
// gallery (true → masonry of images instead of website cards)
function section(title, cards, { note, empty, viewAll, gallery } = {}) {
  const wrap = el("section", "section");

  // Title row: heading on the left, "View all" on the right (when there are more)
  const head = el("div", "section-head");
  head.append(el("h2", "section-title", title));
  if (viewAll) {
    const link = el("a", "view-all", "View all");
    link.href = "#" + viewAll;
    link.append(icon("arrow-right"));
    head.append(link);
  }
  wrap.append(head);
  if (note) wrap.append(el("p", "section-note", note));

  if (!cards.length) {
    const { title: emptyTitle = "Nothing here yet", text = "", noAction = false } = empty || {};
    const label = gallery ? "Upload a screenshot" : formMode() === "archive" ? "Add" : "Suggest a website";
    wrap.append(emptyState({
      title: emptyTitle,
      text,
      action: noAction ? null : { label, icon: "plus", onClick: () => openForm() },
    }));
    return wrap;
  }

  if (gallery) {
    wrap.append(masonry(cards));
  } else {
    const grid = el("div", "grid");
    cards.forEach((c) => grid.append(cardEl(c, cards)));
    wrap.append(grid);
  }
  return wrap;
}

// A heading + one row per card: site icon · title and domain · ↗
// The whole row is the link and opens the website in a new tab.
// With `onDelete`, each row can be swiped / long-pressed to show Delete
function listSection(title, cards, { onDelete } = {}) {
  const wrap = el("section", "section");
  const head = el("div", "section-head");
  head.append(el("h2", "section-title", title));
  wrap.append(head);

  const list = el("div", "link-list");
  for (const item of cards) {
    // Archive rows may have no link: then the row is plain text
    const row = el(item.url ? "a" : "div", "link-row");
    if (item.url) {
      row.href = item.url;
      row.target = "_blank";
      row.rel = "noopener";
    }

    const iconBox = el("span", "link-icon");
    iconBox.append(item.url ? faviconEl(item.url) : icon("type"));

    const text = el("span", "link-text");
    text.append(el("span", "link-title", displayTitle(item.title) || domainOf(item.url)));
    if (item.url) text.append(el("span", "link-domain", domainOf(item.url)));
    row.append(iconBox, text);

    if (item.url) {
      const arrow = el("span", "link-arrow");
      arrow.setAttribute("aria-hidden", "true");
      arrow.append(icon("arrow-up-right"));
      row.append(arrow);
    }
    list.append(onDelete ? swipeRow(row, () => onDelete(item)) : row);
  }
  wrap.append(list);
  return wrap;
}

// "https://www.example.com/page" → "example.com"
function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

// "Nothing here" message: a faded stack of cards, a title, a line of text
// and an optional button. `icon` puts a small icon in the front card.
function emptyState({ title, text, icon: iconName, action }) {
  const box = el("div", "empty");

  const art = el("div", "empty-art");
  art.setAttribute("aria-hidden", "true");
  const front = el("div", "empty-card");
  const square = el("span", "empty-square");
  if (iconName) square.append(icon(iconName));
  const lines = el("span", "empty-lines");
  lines.append(el("span"), el("span"));
  front.append(square, lines);
  art.append(el("div", "empty-card empty-card-back2"), el("div", "empty-card empty-card-back1"), front);

  box.append(art, el("h3", "empty-title", title));
  if (text) box.append(el("p", "empty-text", text));
  if (action) {
    const btn = el("button", "btn btn-ghost empty-action", action.label);
    if (action.icon) btn.prepend(icon(action.icon));
    btn.addEventListener("click", action.onClick);
    box.append(btn);
  }
  return box;
}

/* ---------- 4. Cards ---------- */

// `list` is the set of cards shown with it, for the image viewer's arrows
function cardEl(item, list = [item]) {
  const card = el("article", "card");

  // Image: the Notion "thumbnail" link if set, otherwise an automatic
  // screenshot of the website (see api/thumb.js). Grey box if neither loads.
  card.append(imageEl("card-thumb", item.thumbnail || `api/thumb?id=${encodeURIComponent(item.id)}`));

  // The title link stretches over the whole card (see .card-link in CSS), so
  // clicking anywhere opens the website in a new tab — or, for an uploaded
  // image with no website, opens it enlarged.
  const title = el("h3", "card-title");
  const link = el("a", "card-link", displayTitle(item.title));
  if (item.url) {
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener";
  } else {
    const images = list.filter((c) => !c.url);
    link.href = "#";
    link.addEventListener("click", (e) => {
      e.preventDefault();
      openLightbox(images, images.indexOf(item));
    });
  }
  title.append(link);

  // Bottom row: site icon · title · ↗ (the ↗ is only a picture — the whole
  // card is already the link, so clicking it opens the website too)
  const foot = el("div", "card-foot");
  if (item.url) foot.append(faviconEl(item.url));
  foot.append(title);
  const arrow = el("span", "card-arrow");
  arrow.setAttribute("aria-hidden", "true");
  arrow.append(icon(item.url ? "arrow-up-right" : "maximize-2"));
  foot.append(arrow);
  card.append(foot);

  if (SHOW_DESCRIPTION && item.description) card.append(el("p", "card-desc", item.description));
  return card;
}

// The website's small icon (via Google's favicon service); hidden if none loads
function faviconEl(url) {
  const img = el("img", "card-favicon");
  img.alt = "";
  img.loading = "lazy";
  try {
    img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(url).hostname)}&sz=64`;
  } catch {
    img.hidden = true;
  }
  img.addEventListener("error", () => (img.hidden = true), { once: true });
  return img;
}

// An <img> that shimmers until it loads, and becomes a grey box if it fails
function imageEl(className, src) {
  const img = el("img", `${className} is-loading`);
  img.src = src;
  img.alt = "";
  img.loading = "lazy";
  img.addEventListener("load", () => img.classList.remove("is-loading"), { once: true });
  img.addEventListener("error", () => img.replaceWith(el("div", className)), { once: true });
  return img;
}

function cardsFor(categoryId) {
  return sortCards(state.cards.filter((c) => c.categories.includes(categoryId)));
}

// Order: ⭐ in the title first, then by Notion "order" (empty = last), then newest.
function sortCards(cards) {
  return [...cards].sort(
    (a, b) =>
      isStarred(b) - isStarred(a) ||
      (a.order ?? Infinity) - (b.order ?? Infinity) ||
      b.createdAt - a.createdAt
  );
}

function isStarred(card) {
  return card.title.includes("⭐") ? 1 : 0;
}

// Tagged with config.featuredTag (e.g. "Featured") in Notion's "type" column
function isFeatured(card) {
  return hasTag(card, config.featuredTag);
}

// Does the card have this Notion "type" tag? (any capitalisation)
function hasTag(card, tag) {
  return card.types.some((t) => t.toLowerCase() === String(tag).toLowerCase());
}

// The ⭐ only pins a card to the top of its lists — don't show it in the title
function displayTitle(title) {
  return title.replace(/⭐/g, "").trim();
}

// Search looks at the title, description, link, categories and tags
function matches(card, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [card.title, card.description, card.url, ...card.types, ...(card.tags || [])].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

/* ---------- 5. Gallery (masonry) + image viewer ---------- */

// Columns of images; how many is set by --gallery-columns in the CSS
// (4 desktop, 3 tablet, 2 phone). Images fill the columns left to right.
function masonry(items) {
  const count = galleryColumns();
  const wrap = el("div", "masonry");
  const columns = Array.from({ length: count }, () => wrap.appendChild(el("div", "masonry-col")));

  items.forEach((item, i) => {
    const shot = el("button", "shot");
    shot.setAttribute("aria-label", `View ${displayTitle(item.title)}`);
    shot.append(imageEl("shot-img", item.thumbnail));
    shot.addEventListener("click", () => openLightbox(items, i));
    columns[i % count].append(shot);
  });
  return wrap;
}

function galleryColumns() {
  return Number(getComputedStyle(document.documentElement).getPropertyValue("--gallery-columns")) || 4;
}

// Re-arrange galleries when the screen size changes the number of columns
let lastColumns = galleryColumns();
window.addEventListener("resize", () => {
  if (galleryColumns() !== lastColumns) {
    lastColumns = galleryColumns();
    renderContent();
    drawIcons();
  }
});

// Image viewer: one image enlarged, with previous / next
const viewer = { items: [], index: 0 };

function openLightbox(items, index) {
  viewer.items = items;
  showImage(index);
  if (!lightbox.open) {
    lightbox.showModal();
    $(".lightbox-figure").focus();   // not the ✕, which would show a focus ring
  }
}

function showImage(index) {
  const n = viewer.items.length;
  viewer.index = (index + n) % n;   // wrap around at either end
  const item = viewer.items[viewer.index];
  $("#lightbox-img").src = item.thumbnail;
  $("#lightbox-img").alt = displayTitle(item.title);
  const caption = $("#lightbox-caption");
  caption.innerHTML = "";
  // Gallery images show only their tags (their title is just an automatic
  // "Screenshot <date>"); anything else shows its title and description
  if (item.tags?.length) caption.append(tagList(item.tags));
  else if (item.url) caption.textContent = [displayTitle(item.title), item.description].filter(Boolean).join(" — ");
  lightbox.classList.toggle("is-single", n < 2);
}

$("#lightbox-prev").addEventListener("click", () => showImage(viewer.index - 1));
$("#lightbox-next").addEventListener("click", () => showImage(viewer.index + 1));
lightbox.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") showImage(viewer.index - 1);
  if (e.key === "ArrowRight") showImage(viewer.index + 1);
});
// Clicking the dark area around the image closes it
lightbox.addEventListener("click", (e) => {
  if (e.target === lightbox || e.target.classList.contains("lightbox-figure")) lightbox.close();
});

/* ---------- Locked folder (_archive): PIN pad and list ---------- */

// The locked folder's page: a list once unlocked, otherwise a "locked" note
function renderLocked(cat) {
  document.title = `${cat.name} · ${config.siteName}`;
  if (state.archive.pin) {
    const cards = sortCards(state.archive.cards);
    if (cards.length) content.append(listSection(cat.name, cards, { onDelete: deleteFromArchive }));
    else content.append(section(cat.name, [], { empty: { title: `Nothing in ${cat.name} yet`, text: "Things you add will show up here." } }));
    return;
  }
  const wrap = el("section", "section");
  const head = el("div", "section-head");
  head.append(el("h2", "section-title", cat.name));
  wrap.append(head, emptyState({
    title: "This folder is locked",
    text: "Enter your PIN to open it.",
    icon: "lock",
    action: { label: "Enter PIN", icon: "lock", onClick: openPin },
  }));
  content.append(wrap);
}

// Forget the PIN and the archive's rows (they only live in this page's memory)
function lockArchive() {
  if (!state.archive.pin) return;
  state.archive = { pin: "", cards: [] };
  if (formDialog.open && formMode() === "archive") formDialog.close();
}

// Switching to another tab or app, or closing the page, also locks it
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    if (!state.archive.pin) return;
    lockArchive();
    if (state.loaded) render();
  } else {
    askPinIfLocked();
  }
});

function askPinIfLocked() {
  if (isLocked(activeCategory()) && !state.archive.pin) openPin();
}

const PIN_LENGTH = 6;
const PIN_TEXT = "Use your 6-digit PIN to open this folder.";
let pinEntry = "";
let pinBusy = false;

function openPin() {
  pinEntry = "";
  showPinDots();
  setPinText(PIN_TEXT);
  if (!pinDialog.open) pinDialog.showModal();
  $("#pin-title").focus();   // not a key, which would show a focus ring
}

function showPinDots() {
  $("#pin-dots").querySelectorAll("span").forEach((d, i) => d.classList.toggle("is-filled", i < pinEntry.length));
}

function setPinText(text, isError = false) {
  const p = $("#pin-text");
  p.textContent = text;
  p.classList.toggle("is-error", isError);
}

function pressPinKey(key) {
  if (pinBusy) return;
  if (key === "delete") pinEntry = pinEntry.slice(0, -1);
  else if (pinEntry.length < PIN_LENGTH) pinEntry += key;
  showPinDots();
  if (pinEntry.length === PIN_LENGTH) checkPin();
}

async function checkPin() {
  pinBusy = true;
  pinDialog.classList.add("is-checking");
  try {
    const cards = await fetchArchive(pinEntry);
    state.archive = { pin: pinEntry, cards };
    pinDialog.close();
    render();
  } catch (err) {
    setPinText(err.message, true);
    pinEntry = "";
    showPinDots();
    const dots = $("#pin-dots");
    dots.classList.remove("is-wrong");
    void dots.offsetWidth;            // restart the shake animation
    dots.classList.add("is-wrong");
  } finally {
    pinBusy = false;
    pinDialog.classList.remove("is-checking");
  }
}

async function fetchArchive(pin) {
  const res = await fetch("api/archive", { headers: { "X-Archive-Pin": pin } });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error("Wrong PIN. Try again.");
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  return (reply.cards || []).map(prepareCard);
}

// Add form (title and link, both optional) → api/archive.js
async function saveToArchive() {
  const title = $("#archive-title").value.trim();
  const url = normalizeUrl($("#archive-url").value);
  if (!title && !url) throw new Error("Add a title or a link.");

  const res = await fetch("api/archive", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Archive-Pin": state.archive.pin },
    body: JSON.stringify({ title, url }),
  });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) {
    // The PIN was changed meanwhile: lock the folder again
    state.archive = { pin: "", cards: [] };
    render();
    throw new Error("The PIN has changed. Close this and open the folder again.");
  }
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  state.archive.cards.push(prepareCard(reply.card));
  renderContent();
  drawIcons();
}

// Delete: hide the row at once, then untick "Published" in Notion.
// If that fails, the row comes back.
async function deleteFromArchive(item) {
  state.archive.cards = state.archive.cards.filter((c) => c !== item);
  try {
    const res = await fetch(`api/archive?id=${encodeURIComponent(item.id)}`, {
      method: "DELETE",
      headers: { "X-Archive-Pin": state.archive.pin },
    });
    const reply = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
    showToast("Deleted from _archive");
  } catch (err) {
    state.archive.cards.push(item);
    showToast(`Couldn't delete: ${err.message}`, { error: true });
  }
  renderContent();
  drawIcons();
}

/* ---------- Swipe / long-press to delete (archive rows) ---------- */

const DELETE_WIDTH = 88;      // the red Delete button (px)
const LONG_PRESS_MS = 500;    // desktop: hold this long to show Delete
let openSwipe = null;         // the row whose Delete button is showing

// Wraps a list row: a red Delete button sits behind it at the right end.
// Phones/tablets: swipe left — a short swipe shows Delete, more than half
// the row's width deletes straight away. Desktop: hold the mouse down.
function swipeRow(row, onDelete) {
  const wrap = el("div", "swipe");
  const del = el("button", "swipe-delete", "Delete");
  del.type = "button";
  del.tabIndex = -1;
  row.classList.add("swipe-row");
  row.draggable = false;
  wrap.append(del, row);

  // How far the Delete button has come in from the right (px, ≤ 0). The row
  // gets narrower by that much (its text stays in place), not moved.
  let offset = 0;
  let start = null;               // pointer start: { x, y, offset }
  let dragging = false;           // a horizontal swipe is under way
  let pressTimer = null;
  let suppressClick = false;      // don't open the link after a swipe / long press

  const width = () => wrap.offsetWidth;
  const setOffset = (x, animate) => {
    offset = Math.max(-width(), Math.min(0, x));
    wrap.classList.toggle("is-animating", animate);
    row.style.marginRight = offset ? `${-offset}px` : "";
    if (offset) wrap.classList.add("is-revealed");   // the button is hidden at rest
    del.style.width = Math.max(DELETE_WIDTH, -offset) + "px";
    wrap.classList.toggle("is-past-half", -offset > width() / 2);
  };
  const open = () => {
    if (openSwipe && openSwipe !== close) openSwipe();
    setOffset(-DELETE_WIDTH, true);
    wrap.classList.add("is-open");
    del.tabIndex = 0;
    openSwipe = close;
  };
  function close() {
    setOffset(0, true);
    wrap.classList.remove("is-open");
    del.tabIndex = -1;
    if (openSwipe === close) openSwipe = null;
    // Hide the button again once the row has slid back
    setTimeout(() => { if (!offset) wrap.classList.remove("is-revealed"); }, 300);
  }
  const remove = () => {
    if (openSwipe === close) openSwipe = null;
    // Slide the row out, fold the gap closed, then delete
    setOffset(-width(), true);
    wrap.style.height = wrap.offsetHeight + "px";
    requestAnimationFrame(() => wrap.classList.add("is-removing"));
    setTimeout(onDelete, 320);
  };

  row.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, offset };
    dragging = false;
    if (e.pointerType === "mouse") {
      // Desktop: long press shows Delete
      pressTimer = setTimeout(() => { suppressClick = true; open(); }, LONG_PRESS_MS);
    }
  });

  row.addEventListener("pointermove", (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (e.pointerType === "mouse") {
      if (Math.hypot(dx, dy) > 6) clearTimeout(pressTimer);   // moving cancels the long press
      return;
    }
    if (!dragging) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }   // scrolling the page
      if (Math.abs(dx) < 8) return;
      dragging = true;
      suppressClick = true;
      try { row.setPointerCapture(e.pointerId); } catch {}   // keep getting moves if the finger leaves the row
      if (openSwipe && openSwipe !== close) openSwipe();
    }
    setOffset(start.offset + dx, false);
  });

  const end = () => {
    clearTimeout(pressTimer);
    if (dragging) {
      if (-offset > width() / 2) remove();             // more than half: delete now
      else if (-offset > DELETE_WIDTH / 2) open();     // a bit: show Delete
      else close();
    }
    start = null;
    dragging = false;
  };
  row.addEventListener("pointerup", end);
  row.addEventListener("pointercancel", end);
  row.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") clearTimeout(pressTimer); });

  // A tap on an open row closes it instead of opening the link
  row.addEventListener("click", (e) => {
    if (suppressClick || wrap.classList.contains("is-open")) {
      e.preventDefault();
      if (!suppressClick) close();
    }
    suppressClick = false;
  });
  row.addEventListener("contextmenu", (e) => { if (wrap.classList.contains("is-open")) e.preventDefault(); });
  // Keyboard: Delete key on a focused row shows the button
  row.addEventListener("keydown", (e) => {
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); open(); del.focus(); }
    if (e.key === "Escape") close();
  });

  del.addEventListener("click", remove);
  return wrap;
}

// Tapping or clicking anywhere else closes an open Delete button
document.addEventListener("pointerdown", (e) => {
  if (openSwipe && !e.target.closest(".swipe.is-open")) openSwipe();
});

$("#pin-keys").addEventListener("click", (e) => {
  const key = e.target.closest("[data-key]");
  if (key) pressPinKey(key.dataset.key);
});
// Typing works too: digits, and Backspace to delete
pinDialog.addEventListener("keydown", (e) => {
  if (/^[0-9]$/.test(e.key)) { e.preventDefault(); pressPinKey(e.key); }
  else if (e.key === "Backspace") { e.preventDefault(); pressPinKey("delete"); }
});
$("#pin-dots").addEventListener("animationend", (e) => e.currentTarget.classList.remove("is-wrong"));

/* ---------- 6. Loading skeleton ---------- */

// Grey placeholder cards, shown only if cards take a while to load
function renderSkeleton() {
  if (state.loaded) return;
  content.innerHTML = "";
  const gallery = isGallery(activeCategory());
  const sections = state.activeId === "all" ? 2 : 1;

  for (let s = 0; s < sections; s++) {
    const wrap = el("section", "section");
    wrap.setAttribute("aria-hidden", "true");
    wrap.append(el("div", "skeleton skeleton-title"));

    if (gallery) {
      const fake = Array.from({ length: 8 }, (_, i) => ({ h: [320, 420, 260, 380][i % 4] }));
      const count = galleryColumns();
      const grid = el("div", "masonry");
      const cols = Array.from({ length: count }, () => grid.appendChild(el("div", "masonry-col")));
      fake.forEach((f, i) => {
        const box = el("div", "skeleton");
        box.style.height = f.h + "px";
        cols[i % count].append(box);
      });
      wrap.append(grid);
    } else {
      const grid = el("div", "grid");
      for (let i = 0; i < 4; i++) {
        const card = el("div", "card skeleton-card");
        card.append(el("div", "skeleton card-thumb"), el("div", "skeleton skeleton-line"));
        grid.append(card);
      }
      wrap.append(grid);
    }
    content.append(wrap);
  }
}

/* ---------- 7. Submit / upload form ---------- */

// Website categories only — gallery images are added with Upload instead.
// Option values are the category names, which match the Notion "type" tags.
function fillCategorySelect() {
  const select = $("#category-select");
  for (const group of config.groups) {
    const og = document.createElement("optgroup");
    og.label = group.name;
    for (const cat of group.categories.filter((c) => !isGallery(c) && !isLocked(c))) {
      const opt = el("option", "", cat.name);
      opt.value = cat.name;
      og.append(opt);
    }
    if (og.children.length) select.append(og);
  }
}

function formMode() {
  const cat = activeCategory();
  if (isGallery(cat)) return "upload";
  if (isLocked(cat)) return "archive";
  return "website";
}
let pickedImage = null;   // the File chosen in upload mode

function openForm() {
  closeSidebar();
  showForm();
  formDialog.showModal();
  if (formMode() === "website") {
    form.url.focus();
    showQuotaNote();
  } else {
    // Focus the title, not the ✕ (which would show a focus ring) or an
    // input (which would pop up the phone keyboard)
    $("#form-title").focus();
  }
}

// Reset the form for the current mode
function showForm() {
  form.reset();
  const mode = formMode();
  form.dataset.mode = mode;
  form.querySelectorAll("[data-only]").forEach((n) => (n.hidden = n.dataset.only !== mode));

  if (mode === "archive") {
    $("#form-title").textContent = "Add to _archive";
    $("#send-btn").textContent = "Save";
  } else if (mode === "upload") {
    $("#form-title").textContent = "Upload a screenshot";
    $("#send-btn").textContent = "Upload";
    $("#tags-preview").innerHTML = "";
    $("#password-field").hidden = Boolean(savedPassword());
    setPickedImage(null);
  } else {
    $("#form-title").textContent = "Submit a website";
    $("#send-btn").textContent = "Submit";
    const active = activeCategory();
    if (active && !isGallery(active)) form.type.value = active.name;
  }
  setMessage("");
}

function setMessage(text, isError = false) {
  const msg = $("#form-message");
  msg.textContent = text;
  msg.classList.toggle("is-error", isError);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const mode = form.dataset.mode;
  const sendBtn = $("#send-btn");
  const label = sendBtn.textContent;

  try {
    sendBtn.disabled = true;
    setMessage("");
    if (mode === "archive") {
      sendBtn.textContent = "Saving…";
      await saveToArchive();
      formDialog.close();
      showToast("Saved to _archive");
    } else if (mode === "upload") {
      sendBtn.textContent = "Uploading…";
      await uploadImage();
      formDialog.close();
      showToast("Uploaded to the gallery");
    } else {
      sendBtn.textContent = "Sending…";
      await submitWebsite();
      formDialog.close();
      showToast("Thanks! Your suggestion was sent for review.");
    }
  } catch (err) {
    setMessage(err.message || "Something went wrong. Please try again.", true);
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = label;
  }
});

// A small message that slides in at the bottom (bottom right on desktop)
// and goes away by itself after a few seconds, or with its ✕
const TOAST_MS = 4000;
let toastTimer = null;

function showToast(message, { error = false } = {}) {
  const region = $("#toast-region");
  region.querySelectorAll(".toast").forEach(hideToast);   // one at a time

  const toast = el("div", "toast" + (error ? " is-error" : ""));
  toast.append(icon(error ? "circle-x" : "circle-check", "toast-icon"), el("span", "toast-text", message));
  const close = el("button", "icon-btn toast-close");
  close.setAttribute("aria-label", "Dismiss");
  close.append(icon("x"));
  close.addEventListener("click", () => hideToast(toast));
  toast.append(close);
  region.append(toast);
  drawIcons();

  requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add("is-visible")));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hideToast(toast), TOAST_MS);
}

function hideToast(toast) {
  toast.classList.remove("is-visible");
  toast.classList.add("is-leaving");
  setTimeout(() => toast.remove(), 300);
}

async function submitWebsite() {
  const data = Object.fromEntries(new FormData(form));
  data.url = normalizeUrl(data.url);
  if (data.thumbnail) data.thumbnail = normalizeUrl(data.thumbnail);
  if (!data.url) throw new Error("Please enter the website link.");

  const res = await fetch("api/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const reply = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
}

async function uploadImage() {
  if (!pickedImage) throw new Error("Please choose an image.");
  const password = $("#password-input").value || savedPassword();
  if (!password) throw new Error("Please enter your password.");

  const image = await shrinkImage(pickedImage);
  const res = await fetch("api/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Upload-Password": password },
    body: JSON.stringify({
      image,
      tags: tagsFrom($("#tags-input").value),
    }),
  });
  const reply = await res.json().catch(() => ({}));

  if (res.status === 401) {
    savePassword("");                 // forget a wrong password and ask again
    $("#password-field").hidden = false;
    throw new Error("That password isn't right.");
  }
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));

  savePassword(password);
  // Show it right away (the card list from Notion refreshes within a minute)
  state.cards.push(prepareCard(reply.card));
  renderContent();
  drawIcons();
}

// Phone screenshots can be several MB; make a JPEG at most 1200px wide
// (and 4000px tall) so uploads are quick and fit Vercel's size limit.
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file isn't an image this browser can read."));
      i.src = url;
    });
    const scale = Math.min(1, 1200 / img.naturalWidth, 4000 / img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    let data = canvas.toDataURL("image/jpeg", 0.85);
    if (data.length > 3_500_000) data = canvas.toDataURL("image/jpeg", 0.7);
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// "Onboarding, fintech , #Dark,,onboarding" → ["Onboarding", "fintech", "Dark"]
// (same rules as cleanTags() in api/upload.js: max 10 tags, 30 characters each)
function tagsFrom(text) {
  const seen = new Set();
  const tags = [];
  for (const part of text.split(",")) {
    const tag = part.trim().replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 30);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
    if (tags.length === 10) break;
  }
  return tags;
}

// Tags as small chips
function tagList(tags) {
  const list = el("div", "tag-list");
  tags.forEach((t) => list.append(el("span", "tag", t)));
  return list;
}

// While typing, show the tags that will be saved
$("#tags-input").addEventListener("input", (e) => {
  $("#tags-preview").replaceChildren(...tagList(tagsFrom(e.target.value)).children);
});

// Show the chosen image in the picker
let previewUrl = null;
function setPickedImage(file) {
  pickedImage = file;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = file ? URL.createObjectURL(file) : null;
  $("#image-preview").hidden = !file;
  $("#image-hint").hidden = Boolean(file);
  if (file) $("#image-preview").src = previewUrl;
  else $("#image-preview").removeAttribute("src");
}
$("#image-input").addEventListener("change", (e) => setPickedImage(e.target.files[0] || null));

// The password is remembered in this browser only, after it works once
function savedPassword() {
  try { return localStorage.getItem("uploadPassword") || ""; } catch { return ""; }
}
function savePassword(password) {
  try { password ? localStorage.setItem("uploadPassword", password) : localStorage.removeItem("uploadPassword"); } catch {}
}

// Message for errors that don't come with one (e.g. no API when running locally)
function submitErrorFor(status) {
  if (status === 404 || status === 405 || status === 501) {
    return "This only works on the live site.";
  }
  return "Something went wrong. Please try again.";
}

// Small warning when screenshots for preview images are running low
// (see api/quota.js). Checked once per page visit; nothing shows if unknown.
let quotaRequest = null;
async function showQuotaNote() {
  quotaRequest ||= fetch("api/quota").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const quota = await quotaRequest;
  const note = $("#quota-note");
  if (!quota || !quota.low) return (note.hidden = true);

  const back = quota.resetAt ? ` They're back ${timeFromNow(quota.resetAt)}.` : "";
  $("#quota-text").textContent = quota.out
    ? `Preview screenshots are paused for today, so your submission's image will be added later.${back}`
    : `Only ${quota.remaining} preview screenshot${quota.remaining === 1 ? "" : "s"} left today — images for new submissions may be added later.`;
  note.hidden = false;
}

// e.g. "in about 3 hours" / "in a few minutes"
function timeFromNow(ms) {
  const hours = Math.round((ms - Date.now()) / 3600000);
  if (hours >= 2) return `in about ${hours} hours`;
  if (hours === 1) return "in about an hour";
  return "in a few minutes";
}

/* ---------- 8. Loading cards ---------- */

// Where cards come from, tried in order:
//   1. api/cards      — live from Notion (on Vercel, see api/cards.js)
//   2. data/cms.json  — saved copy from `npm run sync` (used when running locally)
const CARD_SOURCES = ["api/cards", "data/cms.json"];

async function loadCards() {
  const cards = await fetchFirstWorking(CARD_SOURCES);
  state.cards = cards.map(prepareCard);
}

// Each Notion "type" tag is matched to a category by name, e.g. "Web" → #web.
function prepareCard(c) {
  const byName = (name) =>
    allCategories.find((cat) => cat.name.toLowerCase() === name.toLowerCase() || cat.id === name.toLowerCase());
  return {
    ...c,
    categories: c.types.map(byName).filter(Boolean).map((cat) => cat.id),
    createdAt: Date.parse(c.createdAt) || 0,
  };
}

async function fetchFirstWorking(urls) {
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const { cards } = await res.json();
      if (Array.isArray(cards)) return cards;
    } catch {
      // Not available here (or not JSON) — try the next source
    }
  }
  console.warn("No cards available");
  return [];
}

/* ---------- 9. Helpers ---------- */

// Create an element with an optional class and text.
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// A Lucide icon by name (see https://lucide.dev/icons), e.g. icon("search")
function icon(name, className = "") {
  const i = document.createElement("i");
  i.dataset.lucide = name;
  if (className) i.dataset.class = className;
  return i;
}

// Turn every <i data-lucide="..."> into its SVG icon
function drawIcons() {
  if (!window.lucide) return;
  document.querySelectorAll("i[data-lucide]").forEach((i) => {
    const name = i.dataset.lucide;
    const node = lucide.icons[name.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase())];   // "arrow-up-right" → ArrowUpRight
    if (!node) return console.warn(`No Lucide icon named "${name}"`);
    const svg = lucide.createElement(node);
    svg.setAttribute("class", `icon icon-${name} ${i.dataset.class || ""}`.trim());
    svg.setAttribute("aria-hidden", "true");
    i.replaceWith(svg);
  });
}

// "example.com" -> "https://example.com"
function normalizeUrl(value = "") {
  const v = value.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : "https://" + v;
}

// Read the active category from the address (#all, #web, #figma, ...)
function readHash() {
  const id = location.hash.slice(1);
  const wasLocked = isLocked(activeCategory());
  state.activeId = allCategories.some((c) => c.id === id) ? id : "all";
  // Leaving _archive locks it again: coming back needs the PIN
  if (wasLocked && !isLocked(activeCategory())) lockArchive();

  // Open the group that holds the active category
  const group = config.groups.find((g) => g.categories.some((c) => c.id === state.activeId));
  if (group) state.openGroups.add(group.name);
}

function render() {
  renderNav();
  renderContent();
  updateCtaLabels();
  drawIcons();
  placeHighlight();   // again, now that the icons are drawn (they change row heights slightly)
}

/* ---------- 10. Start ---------- */

function fillStaticText() {
  document.querySelectorAll("[data-text]").forEach((n) => {
    const [section, key] = n.dataset.text.split(".");
    n.textContent = config[section][key];
  });
  searchInput.placeholder = config.searchPlaceholder;
}

searchInput.addEventListener("input", () => {
  state.query = searchInput.value.trim();
  render();
});
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    searchInput.value = "";
    state.query = "";
    render();
  }
});

document.querySelectorAll("[data-open-submit]").forEach((b) => b.addEventListener("click", () => openForm()));
document.querySelectorAll("[data-close]").forEach((b) =>
  b.addEventListener("click", () => b.closest("dialog").close())
);
// Close the form when clicking the dark backdrop
// (the dialog fills the screen; a click on it, not on the form, is outside)
formDialog.addEventListener("click", (e) => {
  if (e.target === formDialog) formDialog.close();
});

/* ---------- Search bar: hide on scroll down, show on scroll up ---------- */

const topbar = $(".topbar");
let lastScrollY = window.scrollY;
let scrollTicking = false;

function updateTopbar() {
  const y = window.scrollY;
  const nearTop = y < topbar.offsetHeight + 40;
  const typing = topbar.contains(document.activeElement);   // don't hide the search while it's in use

  if (nearTop || typing || y < lastScrollY - 4) topbar.classList.remove("is-hidden");
  else if (y > lastScrollY + 4) topbar.classList.add("is-hidden");
  topbar.classList.toggle("is-stuck", !nearTop);

  // Ignore tiny moves (trackpads, iPhone bounce) so it doesn't flicker
  if (Math.abs(y - lastScrollY) > 4 || nearTop) lastScrollY = y;
  scrollTicking = false;
}

window.addEventListener("scroll", () => {
  if (!scrollTicking) {
    scrollTicking = true;
    requestAnimationFrame(updateTopbar);
  }
}, { passive: true });

$("#menu-btn").addEventListener("click", openSidebar);
$("#sidebar-close").addEventListener("click", closeSidebar);
$("#sidebar-backdrop").addEventListener("click", closeSidebar);

window.addEventListener("hashchange", () => {
  readHash();
  if (state.loaded) render();
  else { renderNav(); updateCtaLabels(); renderSkeleton(); drawIcons(); placeHighlight(); }
  window.scrollTo({ top: 0 });
  askPinIfLocked();
});

// Phones/tablets: no pinch zoom. iPhone/iPad Safari ignores
// "user-scalable=no" in the viewport tag, so stop its zoom gestures here.
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
// Two fingers on the screen = a pinch: stop it (one finger still scrolls)
document.addEventListener("touchmove", (e) => {
  if (e.touches.length > 1) e.preventDefault();
}, { passive: false });

(async function start() {
  fillStaticText();
  fillCategorySelect();
  readHash();
  render();           // show the layout right away
  askPinIfLocked();   // opened straight at #archive
  const skeleton = setTimeout(renderSkeleton, SKELETON_DELAY);
  await loadCards();
  clearTimeout(skeleton);
  state.loaded = true;
  render();           // then fill in the cards
})();
