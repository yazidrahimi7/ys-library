/*
  SIDEBAR — logo, the menu (groups and categories from config.js) and the
  Submit card. Two highlights glide behind the rows (Motion springs):
    - the active page's highlight slides when you pick another page
    - a hover highlight follows the mouse from row to row
  On tablets and phones the sidebar slides in from the menu button and can be
  dragged closed (src/lib/useDrawer.js).
*/
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
// LazyMotion + m: only the animation code the highlights need (smaller download)
import { LazyMotion, MotionConfig, domAnimation, m as motion } from "motion/react";
import config, { isLocked } from "../config.js";
import { useDrawer } from "../lib/useDrawer.js";
import Icon from "./Icon.jsx";

// Spring for both highlights: fast start, soft landing. No bounce: that's
// kept for things you actually throw.
const GLIDE = { type: "spring", bounce: 0, visualDuration: 0.3 };
const INSTANT = { duration: 0 };

export default function Sidebar({ open, onClose, activeId, query, openGroups, onToggleGroup, onGo, unlocked, ctaLabel, onSubmit }) {
  const panel = useRef(null);
  const backdrop = useRef(null);
  useDrawer({ open, onClose, panel, backdrop });
  return (
    <>
      <aside className={"sidebar" + (open ? " is-open" : "")} id="sidebar" ref={panel}>
        <div className="sidebar-top">
          <a className="logo" href="#all" aria-label="Library home">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <rect x="2" y="2" width="44" height="44" rx="10" fill="#fff" />
              <path d="M14 18c0 7 3 10 7 10s6-3 6-8m0 0v12c0 4-3 7-8 7" fill="none" stroke="#0c0c0c" strokeWidth="3.4" strokeLinecap="round" />
              <circle cx="33" cy="15" r="3" fill="#0c0c0c" />
            </svg>
            <span className="logo-name">{config.siteName}</span>
          </a>
          {/* Only visible on tablet/mobile, where the sidebar slides in */}
          <button className="icon-btn sidebar-close" aria-label="Close menu" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>

        <Nav
          activeId={query ? null : activeId}
          openGroups={openGroups}
          onToggleGroup={onToggleGroup}
          onGo={onGo}
          unlocked={unlocked}
        />

        <div className="promo">
          <div className="promo-art" aria-hidden="true" />
          <p className="promo-heading">{config.promo.heading}</p>
          <p className="promo-text">{config.promo.text}</p>
          <button className="btn-pill" onClick={onSubmit}>
            <Icon name="plus" /> <span>{ctaLabel}</span>
          </button>
        </div>
      </aside>
      <div className={"sidebar-backdrop" + (open ? " is-open" : "")} ref={backdrop} onClick={onClose} />
    </>
  );
}

function Nav({ activeId, openGroups, onToggleGroup, onGo, unlocked }) {
  const navRef = useRef(null);
  const [active, setActive] = useState(null);                 // { y, h } or null
  const [hover, setHover] = useState({ key: null, y: 0, h: 0, jump: true });

  // Where a row is inside the menu. Uses offsetTop (not the screen position),
  // so the rows' small drop-in animation doesn't shift the highlights.
  const place = useCallback((row) => {
    let y = 0;
    for (let n = row; n && n !== navRef.current; n = n.offsetParent) y += n.offsetTop;
    return { y, h: row.offsetHeight };
  }, []);

  const measure = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const row = nav.querySelector(".nav-item.is-active");
    const group = row?.closest(".nav-group");
    // Hidden when nothing is active (search) or its group is closed
    setActive(row && (!group || group.classList.contains("is-open")) ? place(row) : null);
    setHover((h) => {
      if (!h.key) return h;
      const hovered = nav.querySelector(`[data-key="${CSS.escape(h.key)}"]`);
      return hovered ? { ...h, ...place(hovered), jump: false } : h;
    });
  }, [place]);

  useLayoutEffect(measure, [measure, activeId, openGroups, unlocked]);

  // Rows move while a group opens or closes, and when fonts load
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(navRef.current);
    document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [measure]);

  const onPointerOver = (e) => {
    if (e.pointerType !== "mouse") return;   // phones/tablets: no hover
    const row = e.target.closest(".nav-item");
    if (!row || row.dataset.key === hover.key) return;
    // Coming in from outside the menu: appear on the row, then glide from there
    setHover({ key: row.dataset.key, ...place(row), jump: !hover.key });
  };

  return (
    <MotionConfig reducedMotion="user">
    <LazyMotion features={domAnimation} strict>
    <nav className="nav" ref={navRef} onPointerOver={onPointerOver} onPointerLeave={() => setHover((h) => ({ ...h, key: null }))}>
      {/* Hover highlight first, so it sits under the active one */}
      <motion.div
        className="nav-hover"
        aria-hidden="true"
        initial={false}
        animate={{ y: hover.y, height: hover.h, opacity: hover.key ? 1 : 0 }}
        transition={hover.jump ? { y: INSTANT, height: INSTANT, opacity: { duration: 0.18 } } : { ...GLIDE, opacity: { duration: 0.18 } }}
      />
      <motion.div
        className="nav-highlight"
        aria-hidden="true"
        initial={false}
        animate={active ? { y: active.y, height: active.h, opacity: 1 } : { opacity: 0 }}
        transition={{ ...GLIDE, opacity: { duration: 0.15 } }}
      />

      <NavItem dataKey="all" className="nav-all" active={activeId === "all"} onClick={() => onGo("all")}>All</NavItem>

      {config.groups.map((group) => {
        const isOpen = openGroups.has(group.name);
        return (
          <div key={group.name} className={"nav-group" + (isOpen ? " is-open" : "")}>
            <NavItem dataKey={"group:" + group.name} aria-expanded={isOpen} onClick={() => onToggleGroup(group.name)}>
              {group.name}
              <Icon name="chevron-down" className="nav-chevron" />
            </NavItem>
            <div className="nav-group-items">
              <div>
                {group.categories.map((cat, i) =>
                  isLocked(cat) ? (
                    <LockedItem key={cat.id} cat={cat} index={i} active={activeId === cat.id} unlocked={unlocked} onOpen={() => onGo(cat.id)} />
                  ) : (
                    <NavItem key={cat.id} dataKey={cat.id} className="nav-sub" style={{ "--i": i }} active={activeId === cat.id} onClick={() => onGo(cat.id)}>
                      {cat.name}
                    </NavItem>
                  )
                )}
              </div>
            </div>
          </div>
        );
      })}
    </nav>
    </LazyMotion>
    </MotionConfig>
  );
}

function NavItem({ dataKey, active, className = "", children, ...props }) {
  // The first child is the label, kept in a <span> like before
  const [label, ...rest] = Array.isArray(children) ? children : [children];
  return (
    <button data-key={dataKey} className={["nav-item", className, active && "is-active"].filter(Boolean).join(" ")} {...props}>
      <span>{label}</span>
      {rest}
    </button>
  );
}

// A locked folder opens like a folder on a computer: one click selects it,
// a double-click (or double-tap, or Enter) opens it.
function LockedItem({ cat, index, active, unlocked, onOpen }) {
  const [selected, setSelected] = useState(false);
  const lastClick = useRef(0);

  // Clicking anywhere else clears the "selected" look
  useEffect(() => {
    if (!selected) return;
    const clear = (e) => { if (!e.target.closest(".nav-locked")) setSelected(false); };
    document.addEventListener("click", clear);
    return () => document.removeEventListener("click", clear);
  }, [selected]);

  const onClick = (e) => {
    const now = Date.now();
    if (e.detail === 0 || now - lastClick.current < 450) {   // keyboard, or the 2nd click
      lastClick.current = 0;
      setSelected(false);
      onOpen();
    } else {
      lastClick.current = now;
      setSelected(true);
    }
  };

  return (
    <NavItem
      dataKey={cat.id}
      className={"nav-sub nav-locked" + (selected ? " is-selected" : "")}
      style={{ "--i": index }}
      active={active}
      title="Double-click to open"
      onClick={onClick}
    >
      {cat.name}
      <Icon name={unlocked ? "lock-open" : "lock"} className="nav-lock" />
    </NavItem>
  );
}
