/*
  APP — page state and what shows where.
  Pages come from the address: #all, #web, #figma… (see src/config.js).
*/
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import config, { allCategories, isGallery, isLocked } from "./config.js";
import { cardsFor, displayTitle, hasTag, isFeatured, isNote, loadCards, matches, newCards, notesFor, savedPassword, searchCards, sortCards } from "./lib/cards.js";
import { deleteFromArchive, rowsInTab } from "./lib/archive.js";
import {
  PasswordError, rememberPicture, rememberRemoved, removeCard, restoreCard, restoreScreenshot,
  newPicture, withNewPictures, withoutRemoved,
} from "./lib/removeCard.js";
import Sidebar from "./components/Sidebar.jsx";
import Topbar from "./components/Topbar.jsx";
import { CardGrid, EmptyState, LinkList, ListSearch, Masonry, MoreList, SectionHead, Skeleton, TabChips } from "./components/Cards.jsx";
import FormDialog from "./components/FormDialog.jsx";
import PinDialog from "./components/PinDialog.jsx";
import PasswordDialog from "./components/PasswordDialog.jsx";
import Lightbox from "./components/Lightbox.jsx";
import { useToast } from "./components/Toast.jsx";
import { useScreenshotReminder } from "./lib/useScreenshotReminder.js";

// The right-click menu is downloaded after the cards are on screen
const CardMenu = lazy(() => import("./components/CardMenu.jsx"));

// How many cards each category shows on the "All" page before "View all"
const PREVIEW_COUNT = 8;
// Show the loading skeleton only if cards take longer than this (ms)
const SKELETON_DELAY = 250;
// A card counts as new for this many days ("New" on the All page)
const NEW_DAYS = 30;
const NEW_COUNT = 4;   // one row
// How long _archive stays open while you choose a photo (ms)
const PICKING_TIME = 3 * 60 * 1000;

const idFromHash = () => {
  const id = location.hash.slice(1);
  return allCategories.some((c) => c.id === id) ? id : "all";
};
const groupOf = (id) => config.groups.find((g) => g.categories.some((c) => c.id === id));

export default function App() {
  const toast = useToast();
  const [cards, setCards] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [activeId, setActiveId] = useState(idFromHash);
  const [query, setQuery] = useState("");
  const [openGroups, setOpenGroups] = useState(() => {
    // One group at a time: the current page's, or the one marked `open` in config.js
    const g = groupOf(idFromHash()) || config.groups.find((g) => g.open);
    return new Set(g ? [g.name] : []);
  });
  // The locked folder (_archive): its PIN once entered, and its rows.
  // Kept in memory only, so it locks again on reload or when you leave.
  const [archive, setArchive] = useState({ pin: "", cards: [] });
  const [tabId, setTabId] = useState("");           // the open _archive tab ("" = the first)
  const [tabQuery, setTabQuery] = useState("");     // its own search box
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [asking, setAsking] = useState(null);       // { item, action } waiting for the password
  const [retaking, setRetaking] = useState(() => new Set());   // ids getting a new screenshot
  const contentRef = useRef(null);
  const picking = useRef(false);                // choosing a photo right now
  const [viewer, setViewer] = useState(null);   // { items, index } in the image viewer

  useScreenshotReminder(cards, toast);

  const active = allCategories.find((c) => c.id === activeId);
  const activeRef = useRef(activeId);
  activeRef.current = activeId;
  const locked = isLocked(active) && !archive.pin;
  const tab = active?.tabs?.find((t) => t.id === tabId) || active?.tabs?.[0];
  const mode = isGallery(active) ? "upload" : isLocked(active) ? "archive" : "website";
  const ctaLabel = { upload: "Upload", archive: "Add", website: "Submit" }[mode];
  const ctaAria = { upload: "Upload a screenshot", archive: `Add to ${tab?.name}`, website: "Submit a website" }[mode];
  const submitText = { upload: "Upload a screenshot", archive: "Add", website: config.suggestText }[mode];

  // Load the cards; show grey placeholders if that takes a moment
  useEffect(() => {
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY);
    loadCards().then((list) => {
      clearTimeout(timer);
      setCards(withNewPictures(withoutRemoved(list)));
      setLoaded(true);
    });
    return () => clearTimeout(timer);
  }, []);

  const lock = useCallback(() => {
    setArchive({ pin: "", cards: [] });
    setTabId("");
    setTabQuery("");
    setViewer((v) => (v?.items[0]?.types.includes("_archive") ? null : v));
    setFormOpen((open) => (open && mode === "archive" ? false : open));
  }, [mode]);

  // Address changes: switch page, open its group, scroll to the top.
  // Leaving _archive locks it again.
  useEffect(() => {
    const onHash = () => {
      const id = idFromHash();
      const byId = (x) => allCategories.find((c) => c.id === x);
      if (isLocked(byId(activeRef.current)) && !isLocked(byId(id))) lock();
      setActiveId(id);
      const g = groupOf(id);
      if (g) setOpenGroups((s) => (s.has(g.name) ? s : new Set([g.name])));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [lock]);

  // On a locked page without the PIN: ask for it
  useEffect(() => { if (locked) setPinOpen(true); }, [locked, activeId]);

  // Switching to another tab or app, or closing the page, locks _archive too
  useEffect(() => {
    // Choosing a photo can count as leaving on phones: then wait a while first
    let timer = 0, leftAt = 0;
    const onVisibility = () => {
      clearTimeout(timer);
      if (document.visibilityState === "hidden") {
        if (!picking.current) return lock();
        leftAt = Date.now();
        timer = setTimeout(lock, PICKING_TIME);
        return;
      }
      if (picking.current) {
        picking.current = false;
        if (Date.now() - leftAt < PICKING_TIME) return;
        lock();   // the timer may not have run in the background
      }
      if (isLocked(allCategories.find((c) => c.id === idFromHash()))) setPinOpen(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [lock]);

  const goTo = (id) => {
    setSidebarOpen(false);
    setQuery("");
    if (location.hash !== "#" + id) location.hash = id;
  };
  // Opening a group closes the one that was open
  const toggleGroup = (name) => setOpenGroups((s) => new Set(s.has(name) ? [] : [name]));
  // On a locked _archive, ask for the PIN first: nothing can be saved without it
  const openForm = () => { setSidebarOpen(false); locked ? setPinOpen(true) : setFormOpen(true); };

  // The S key opens the form too, except while typing or with something open
  const openFormRef = useRef(openForm);
  openFormRef.current = openForm;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key.toLowerCase() !== "s" || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector("dialog[open], [role='menu']")) return;
      e.preventDefault();   // or the "s" lands in the form's first field
      openFormRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // To add a sound when the sidebar opens: put the file in public/sounds/
  // and call playSound("name") from src/lib/sound.js here
  const openSidebar = () => setSidebarOpen(true);
  const openImage = (items, index) => setViewer({ items, index });

  // Delete: hide the row at once, then untick "Published" in Notion.
  // If that fails, the row comes back.
  const removeFromArchive = async (item) => {
    // A video can't be brought back, and a swipe is easily made by accident
    if (item.video !== undefined && !window.confirm("Delete this note and its video? The video can't be brought back.")) return;
    setArchive((a) => ({ ...a, cards: a.cards.filter((c) => c !== item) }));
    try {
      const { videoLeft } = await deleteFromArchive(archive.pin, item.id);
      if (videoLeft) toast("Note deleted, but its video is still in Vercel's storage", { error: true });
      else toast("Deleted from _archive");
    } catch (err) {
      setArchive((a) => ({ ...a, cards: [...a.cards, item] }));
      toast(`Couldn't delete: ${err.message}`, { error: true });
    }
  };

  // Delete from the right-click menu: hide the card, then tag it "delete" and
  // unpublish it in Notion. The first time, ask for the password.
  const hideCard = (item) => { rememberRemoved(item.id, true); setCards((list) => list.filter((c) => c.id !== item.id)); };
  const showCard = (item) => { rememberRemoved(item.id, false); setCards((list) => (list.some((c) => c.id === item.id) ? list : [...list, item])); };
  const sayRemoved = (item) => toast(`Deleted “${displayTitle(item.title)}”`, { action: { label: "Undo", onClick: () => undoRemove(item) } });
  const undoRemove = async (item) => {
    try {
      await restoreCard(item.id);
      showCard(item);
      toast("It's back");
    } catch (err) {
      toast(`Couldn't undo: ${err.message}`, { error: true });
    }
  };
  const onRemove = useCallback(async (item) => {
    const password = savedPassword();
    if (!password) return setAsking({ item, action: "delete" });
    hideCard(item);
    try {
      await removeCard(item.id, password);
      sayRemoved(item);
    } catch (err) {
      showCard(item);
      if (err instanceof PasswordError) setAsking({ item, action: "delete" });
      else toast(`Couldn't delete: ${err.message}`, { error: true });
    }
  }, [toast]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Retake screenshot and Use social preview, from the same menu. It takes 10-30 seconds: the card
  // shimmers meanwhile, and keeps its old picture if the new one fails.
  const setPicture = (item, thumbnail) => {
    rememberPicture(item.id, thumbnail);
    setCards((list) => list.map((c) => (c.id === item.id ? { ...c, thumbnail } : c)));
  };
  const retake = async (item, action, password) => {
    const busy = (on) => setRetaking((ids) => { const next = new Set(ids); on ? next.add(item.id) : next.delete(item.id); return next; });
    const name = displayTitle(item.title);
    busy(true);
    toast(action === "preview" ? `Getting the preview of “${name}”…` : `Taking a new screenshot of “${name}”…`, { icon: "camera" });
    try {
      const { thumbnail, previous, kind } = await newPicture(item.id, action === "preview" ? "preview" : "screenshot", password);
      await new Promise((done) => {                // load it first, so it swaps in at once
        const img = new Image();
        img.onload = img.onerror = done;
        img.src = thumbnail;
      });
      setPicture(item, thumbnail);
      const message = kind === "screenshot" ? `New screenshot of “${name}”`
        : action === "preview" ? `“${name}” now uses its social preview`
        : `Screenshot blocked, so “${name}” uses its social preview`;
      toast(message, { action: { label: "Undo", onClick: () => undoRetake(item, previous) } });
    } catch (err) {
      if (err instanceof PasswordError) throw err;
      toast(`No new picture. ${err.message}`, { error: true });
    } finally {
      busy(false);
    }
  };
  const undoRetake = async (item, previous) => {
    try {
      await restoreScreenshot(item.id, previous);
      setPicture(item, previous);
      toast("The old picture is back");
    } catch (err) {
      toast(`Couldn't undo: ${err.message}`, { error: true });
    }
  };
  const onRetake = (item, action) => {
    const password = savedPassword();
    if (!password) return setAsking({ item, action });
    retake(item, action, password).catch(() => setAsking({ item, action }));   // wrong password
  };

  const withPassword = async (password) => {
    const { item, action } = asking;
    if (action === "delete") {
      await removeCard(item.id, password);
      hideCard(item);
      setAsking(null);
      sayRemoved(item);
    } else {
      // Close once the password is accepted or the work is under way; a wrong one answers in ~2 s
      const work = retake(item, action, password);
      await Promise.race([work, new Promise((r) => setTimeout(r, 4000))]);
      setAsking(null);
      work.catch(() => setAsking({ item, action }));
    }
  };

  // The page title in the browser tab
  useEffect(() => {
    document.title = query ? `Search · ${config.siteName}` : active ? `${active.name} · ${config.siteName}` : config.siteName;
  }, [query, active]);

  const content = useMemo(() => {
    if (!loaded) {
      return showSkeleton ? <Skeleton sections={activeId === "all" ? 2 : 1} gallery={isGallery(active)} /> : null;
    }
    const emptyAction = (label) => ({ label, icon: "plus", onClick: openForm });

    // Search results
    if (query) {
      const results = searchCards(cards, query);
      const sites = results.filter((c) => !isNote(c));
      const notes = results.filter(isNote);
      return (
        <section className="section">
          <SectionHead title={`Results for “${query}”`} note={`${results.length} result${results.length === 1 ? "" : "s"}`} />
          {sites.length > 0 && <CardGrid cards={sites} onOpenImage={openImage} />}
          <MoreList items={notes} />
          {!results.length && <EmptyState title="No results" text="Nothing matches your search. Try another word." />}
        </section>
      );
    }

    // "All": Featured + a preview of every category + "More" list at the bottom
    if (activeId === "all") {
      const featured = sortCards(cards.filter((c) => isFeatured(c) && !isNote(c)));
      const fresh = newCards(cards, NEW_COUNT, NEW_DAYS);
      const more = sortCards(cards.filter((c) => hasTag(c, config.moreTag)));
      return (
        <>
          {featured.length > 0 && (
            <section className="section"><SectionHead title="Featured" /><CardGrid cards={featured} onOpenImage={openImage} /></section>
          )}
          {fresh.length > 0 && (
            <section className="section"><SectionHead title="New" /><CardGrid oneRow cards={fresh} onOpenImage={openImage} /></section>
          )}
          {allCategories.map((cat) => {
            if (isGallery(cat) || isLocked(cat)) return null;   // own page only
            const list = cardsFor(cards, cat.id);
            if (!list.length) return null;   // its notes ("More") are on its own page
            return (
              <section className="section" key={cat.id}>
                <SectionHead title={cat.name} viewAll={list.length > PREVIEW_COUNT ? cat.id : null} />
                <CardGrid cards={list.slice(0, PREVIEW_COUNT)} onOpenImage={openImage} />
              </section>
            );
          })}
          {more.length > 0 && (
            <section className="section"><SectionHead title={config.moreHeading} /><LinkList items={more} /></section>
          )}
          {!cards.length && (
            <section className="section">
              <SectionHead title="All" />
              <EmptyState title="Nothing here yet" text="New finds will show up here." action={emptyAction("Suggest a website")} />
            </section>
          )}
        </>
      );
    }

    // The locked folder: a list once unlocked, otherwise a "locked" note
    if (isLocked(active)) {
      const rows = sortCards(rowsInTab(archive.cards, active.tabs, tab));
      const list = rows.filter((c) => matches({ ...c, types: [] }, tabQuery));   // not the tab's own name
      return (
        <section className="section">
          <SectionHead title={active.name} />
          {archive.pin && (
            <div className="list-tools">
              <TabChips tabs={active.tabs} active={tab} onChange={(t) => { setTabId(t.id); setTabQuery(""); }} />
              {tab.notes && <ListSearch label={`Search ${tab.name}`} value={tabQuery} onChange={setTabQuery} />}
            </div>
          )}
          {archive.pin ? (
            list.length
              ? tab.images ? <Masonry items={list} onOpenImage={openImage} blurred /> : <LinkList key={tab.id} items={list} onDelete={removeFromArchive} />
              : rows.length
                ? <EmptyState title="No results" text="Nothing matches your search. Try another word." />
                : <EmptyState title={`Nothing in ${tab.name} yet`} text="Things you add will show up here." action={emptyAction("Add")} />
          ) : (
            <EmptyState title="This folder is locked" text="Enter your PIN to open it." icon="lock" action={{ label: "Enter PIN", icon: "lock", onClick: () => setPinOpen(true) }} />
          )}
        </section>
      );
    }

    // One category
    const list = cardsFor(cards, active.id);
    const gallery = isGallery(active);
    const notes = gallery ? [] : notesFor(cards, active.id);
    return (
      <section className="section">
        <SectionHead title={active.name} />
        {list.length === 0 ? notes.length === 0 && (
          <EmptyState
            title={`Nothing in ${active.name} yet`}
            text={gallery ? "Uploaded screenshots will show up here." : "New finds will show up here."}
            action={emptyAction(gallery ? "Upload a screenshot" : "Suggest a website")}
          />
        ) : gallery ? (
          <Masonry items={list} onOpenImage={openImage} />
        ) : (
          <CardGrid cards={list} onOpenImage={openImage} />
        )}
        <MoreList items={notes} />
      </section>
    );
  }, [loaded, showSkeleton, query, cards, activeId, active, archive, tab, tabQuery]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="app">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeId={activeId}
        query={query}
        openGroups={openGroups}
        onToggleGroup={toggleGroup}
        onGo={goTo}
        unlocked={Boolean(archive.pin)}
        submitText={submitText}
        onSubmit={openForm}
      />

      <main className="main">
        <Topbar
          query={query}
          onQuery={setQuery}
          onMenu={openSidebar}
          onSubmit={openForm}
          submitLabel={ctaAria}
          ctaLabel={ctaLabel}
          page={query ? "Search" : active?.name || "All"}
        />
        <div id="content" ref={contentRef}>{content}</div>
        {/* Cards getting a new screenshot shimmer */}
        {retaking.size > 0 && <style>{[...retaking].map((id) => `.card[data-card="${id}"] .card-frame::after`).join(",") + "{content:\"\"}"}</style>}
        {loaded && <Suspense fallback={null}><CardMenu area={contentRef} cards={tab?.images ? archive.cards : cards} retaking={retaking} onRetake={onRetake} onRemove={tab ? removeFromArchive : onRemove} /></Suspense>}
      </main>

      <FormDialog
        open={formOpen}
        mode={mode}
        activeCategory={active}
        archivePin={archive.pin}
        archiveTab={tab}
        onClose={() => { picking.current = false; setFormOpen(false); }}
        onPicking={(on) => { picking.current = on; }}
        onUploaded={(card) => setCards((list) => [...list, card])}
        onArchived={(card) => {
          // Locked while a video was still uploading? It's there after the PIN.
          setArchive((a) => (a.pin ? { ...a, cards: [...a.cards.filter((c) => c.id !== card.id), card] } : a));
          setTabQuery("");
        }}
        onPinChanged={() => setArchive({ pin: "", cards: [] })}
      />
      <PinDialog
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        onUnlock={(pin, list) => { setArchive({ pin, cards: list }); setPinOpen(false); }}
      />
      <PasswordDialog request={asking} onConfirm={withPassword} onClose={() => setAsking(null)} />
      <Lightbox viewer={viewer} onChange={setViewer} onClose={() => setViewer(null)} />
    </div>
  );
}
