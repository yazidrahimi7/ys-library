/*
  TOPBAR — desktop: where you are ("Library / Web"), search (⌘K / Ctrl K)
  and the Submit button. Tablet/phone: menu button, search, + button.
  Hides when you scroll down, slides back as soon as you scroll up.
*/
import { useEffect, useRef } from "react";
import config from "../config.js";
import Icon from "./Icon.jsx";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export default function Topbar({ query, onQuery, onMenu, onSubmit, submitLabel, ctaLabel, page }) {
  const bar = useRef(null);
  const input = useRef(null);

  // ⌘K (Mac) / Ctrl K: jump to the search
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const topbar = bar.current;
    let lastY = window.scrollY;
    let ticking = false;

    const update = () => {
      const y = window.scrollY;
      const nearTop = y < topbar.offsetHeight + 40;
      const typing = topbar.contains(document.activeElement);   // don't hide the search while it's in use
      if (nearTop || typing || y < lastY - 4) topbar.classList.remove("is-hidden");
      else if (y > lastY + 4) topbar.classList.add("is-hidden");
      topbar.classList.toggle("is-stuck", y > 2);   // see-through once cards pass under it
      // Ignore tiny moves (trackpads, iPhone bounce) so it doesn't flicker
      if (Math.abs(y - lastY) > 4 || nearTop) lastY = y;
      ticking = false;
    };
    const onScroll = () => {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    };
    update();   // a new page starts at the top, and that doesn't always count as scrolling
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [page]);

  return (
    <div className="topbar" ref={bar}>
      <button className="icon-btn menu-btn" aria-label="Open menu" onClick={onMenu}>
        <Icon name="menu" />
      </button>
      {/* Desktop only: where you are */}
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href="#all">{config.siteName}</a>
        <span aria-hidden="true">/</span>
        <span className="crumbs-here" aria-current="page">{page}</span>
      </nav>
      <label className="search">
        <Icon name="search" />
        <input
          ref={input}
          type="search"
          autoComplete="off"
          aria-label="Search websites"
          placeholder={config.searchPlaceholder}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { onQuery(""); e.currentTarget.blur(); } }}
        />
        {!query && <kbd className="search-kbd" aria-hidden="true">{isMac ? "⌘K" : "Ctrl K"}</kbd>}
      </label>
      {/* Desktop only: a white button, like "Share" in the Sela dashboard */}
      <button className="btn btn-primary topbar-cta" onClick={onSubmit}>
        <Icon name="plus" /> {ctaLabel}
      </button>
      {/* Only visible on tablet/mobile (the sidebar's Submit card is hidden there) */}
      <button className="icon-btn submit-btn" aria-label={submitLabel} onClick={onSubmit}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
