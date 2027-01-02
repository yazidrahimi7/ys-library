/*
  CARDS — website cards, the image gallery (masonry), link lists, the
  "nothing here" message and the loading skeleton.
*/
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { videoKind } from "../lib/videoKind.js";
import config from "../config.js";
import { displayTitle, domainOf } from "../lib/cards.js";
import Icon from "./Icon.jsx";
// _archive's swipe list only loads once the folder is opened (it brings
// its own libraries, which the rest of the site doesn't need)
const ArchiveList = lazy(() => import("./ArchiveList.jsx"));
const Av1Video = lazy(() => import("./Av1Video.jsx"));


// A heading + optional "View all" link and note
export function SectionHead({ title, viewAll, note }) {
  return (
    <>
      <div className="section-head">
        <h2 className="section-title">{title}</h2>
        {viewAll && (
          <a className="view-all" href={"#" + viewAll}>
            View all <Icon name="arrow-right" />
          </a>
        )}
      </div>
      {note && <p className="section-note">{note}</p>}
    </>
  );
}

// `list` is the set of cards shown with it, for the image viewer's arrows
export function Card({ item, list, onOpenImage }) {
  // Clicking anywhere on the card opens the website in a new tab (the title
  // link stretches over the card) — or, for an uploaded image, enlarges it.
  const linkProps = item.url
    ? { href: item.url, target: "_blank", rel: "noopener" }
    : { href: "#", onClick: (e) => {
        e.preventDefault();
        const images = list.filter((c) => !c.url);
        onOpenImage(images, images.indexOf(item));
      } };

  return (
    <article className="card" data-card={item.id}>
      {/* The Notion "thumbnail" link, or an automatic screenshot (api/thumb.js) */}
      <div className="card-frame">
        <LazyImage
          key={item.thumbnail}   // a new picture starts afresh
          className="card-thumb"
          src={item.thumbnail || `/api/thumb?id=${encodeURIComponent(item.id)}`}
          standIn={item.url && <NoPicture url={item.url} />}
          showStandIn={!item.thumbnail}
        />
      </div>
      <div className="card-foot">
        {item.url && <Favicon url={item.url} />}
        <h3 className="card-title">
          <a className="card-link" {...linkProps}>{displayTitle(item.title)}</a>
        </h3>
        <span className="card-arrow" aria-hidden="true">
          <Icon name={item.url ? "arrow-up-right" : "maximize-2"} />
        </span>
      </div>
      {item.description && <p className="card-desc">{item.description}</p>}
    </article>
  );
}

export function CardGrid({ cards, onOpenImage, oneRow = false }) {
  return (
    <div className={"grid" + (oneRow ? " is-one-row" : "")}>
      {cards.map((c, i) => <Card key={`${c.id}-${i}`} item={c} list={cards} onOpenImage={onOpenImage} />)}
    </div>
  );
}

// An image that shimmers until it loads. If it fails it's tried once more, and
// then `standIn` (or a grey box) takes its place. With `showStandIn` the
// stand-in is there from the start, until the image turns up.
export function LazyImage({ className, src, alt = "", standIn = null, showStandIn = false }) {
  const [state, setState] = useState("loading");   // loading → (retry) → loaded / failed
  useEffect(() => setState("loading"), [src]);
  const waiting = state === "loading" || state === "retry";
  const cover = standIn && <div className={className + " card-blank"}>{standIn}</div>;
  if (state === "failed") return cover || <div className={className} />;
  const img = (
    <img
      key={state === "retry" ? "retry" : "first"}
      className={className + (waiting ? (showStandIn && cover ? " is-behind" : " is-loading") : "")}
      src={state === "retry" && !src.includes("X-Amz-") ? `${src}${src.includes("?") ? "&" : "?"}retry=1` : src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onLoad={() => setState("loaded")}
      // No second try for automatic screenshots: each try takes seconds
      onError={() => setState(state === "loading" && !showStandIn ? "retry" : "failed")}
    />
  );
  return waiting && showStandIn && cover ? <>{cover}{img}</> : img;
}

// Instead of a picture: the site's icon and address
function NoPicture({ url }) {
  return (
    <>
      <Favicon url={url} />
      <span>{domainOf(url)}</span>
    </>
  );
}

// The website's small icon (via Google's favicon service); hidden if none loads
export function Favicon({ url }) {
  const [failed, setFailed] = useState(false);
  let host = "";
  try { host = new URL(url).hostname; } catch {}
  if (!host || failed) return null;
  return (
    <img
      className="card-favicon"
      alt=""
      loading="lazy"
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`}
      onError={() => setFailed(true)}
    />
  );
}

// Columns of images; how many is set by --gallery-columns in the CSS
// (4 desktop, 3 tablet, 2 phone). Images fill the columns left to right.
// With `blurred`, each image is blurred until it's double-clicked. Then one
// click opens it, and another double-click blurs it again. Leaving the gallery
// blurs them all.
const DOUBLE_CLICK_MS = 450;
const OPEN_WAIT_MS = 300;   // a click on a clear image waits this long for a second one
export function Masonry({ items, onOpenImage, blurred = false }) {
  const [shown, setShown] = useState(() => new Set());
  const last = useRef({ id: null, time: -Infinity });   // the click before this one
  const switched = useRef({ id: null, time: -Infinity });   // the last blur / unblur
  const opening = useRef(0);
  useEffect(() => () => clearTimeout(opening.current), []);   // never open after the folder locks
  const isBlurred = (item) => blurred && !shown.has(item.id);

  const open = (item, known = shown) => {
    // The viewer's arrows skip images that are still blurred
    const list = blurred ? items.filter((c) => known.has(c.id)) : items;
    onOpenImage(list, list.indexOf(item));
  };
  // Clicks are timed here because phones don't reliably send "dblclick"
  const onClick = (e, item) => {
    if (!blurred) return open(item);
    clearTimeout(opening.current);
    const within = (ref, ms) => ref.current.id === item.id && e.timeStamp - ref.current.time < ms;
    const now = { id: item.id, time: e.timeStamp };

    // detail 0: the keyboard, or "View image" in the right-click menu
    if (e.detail === 0) {
      const next = new Set(shown).add(item.id);
      setShown(next);
      return open(item, next);
    }
    if (within(switched, DOUBLE_CLICK_MS)) return;   // a third quick click does nothing
    if (within(last, isBlurred(item) ? DOUBLE_CLICK_MS : OPEN_WAIT_MS)) {
      const next = new Set(shown);
      if (!next.delete(item.id)) next.add(item.id);
      setShown(next);
      switched.current = now;
      last.current = { id: null, time: -Infinity };
      return;
    }
    last.current = now;
    if (!isBlurred(item)) opening.current = setTimeout(() => open(item), OPEN_WAIT_MS);
  };

  const count = useGalleryColumns();
  const columns = Array.from({ length: count }, () => []);
  items.forEach((item, i) => columns[i % count].push([item, i]));
  return (
    <div className="masonry">
      {columns.map((col, c) => (
        <div className="masonry-col" key={c}>
          {col.map(([item, i]) => (
            <button className={"shot" + (isBlurred(item) ? " is-blurred" : "")} data-card={item.id} key={`${item.id}-${i}`} aria-label={`${isBlurred(item) ? "Blurred image:" : "View"} ${displayTitle(item.title)}`} onClick={(e) => onClick(e, item)}>
              <LazyImage className="shot-img" src={item.thumbnail} />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export function useGalleryColumns() {
  const read = () => Number(getComputedStyle(document.documentElement).getPropertyValue("--gallery-columns")) || 4;
  const [count, setCount] = useState(read);
  useEffect(() => {
    const onResize = () => setCount(read());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return count;
}

// One row per item: site icon · title and domain · ↗. The whole row is the
// link (new tab). With onDelete, rows can be swiped / long-pressed to delete.
export function LinkList({ items, onDelete }) {
  if (onDelete) {
    return (
      <Suspense fallback={<div className="link-list">{items.map((item) => <LinkRow key={item.id} item={item} />)}</div>}>
        <ArchiveList items={items} onDelete={onDelete} Row={LinkRow} />
      </Suspense>
    );
  }
  return (
    <div className="link-list">
      {items.map((item, i) => <LinkRow key={`${item.id}-${i}`} item={item} />)}
    </div>
  );
}

// Notes (no link, just a title and description) below a category's cards
export function MoreList({ items }) {
  if (!items.length) return null;
  return (
    <div className="more">
      <h3 className="more-title">{config.moreHeading}</h3>
      <LinkList items={items} />
    </div>
  );
}

function LinkRow({ item, bare = false }) {
  // Notes and archive rows may have no link: then the row is plain text.
  // Inside a swipe row ("bare") the swipe row draws the padding and lines,
  // and the link can't be dragged (so a mouse drag swipes instead).
  const Tag = item.url ? "a" : "div";
  const linkProps = item.url ? { href: item.url, target: "_blank", rel: "noopener", draggable: false } : {};
  return (
    <Tag className={"link-row" + (bare ? " is-bare" : "") + (item.url ? "" : " is-note")} {...linkProps} data-card={bare ? undefined : item.id}>
      <span className="link-icon">{item.url ? <Favicon url={item.url} /> : <Icon name="type" />}</span>
      <span className="link-text">
        <span className="link-title">{displayTitle(item.title) || domainOf(item.url)}</span>
        {item.url && <span className="link-domain">{domainOf(item.url)}</span>}
        {!item.url && item.description && <span className="link-note">{item.description}</span>}
        {item.video !== undefined && <NoteVideo src={item.video} backup={item.videoBackup} title={displayTitle(item.title)} />}
      </span>
      {item.url && (
        <span className="link-arrow" aria-hidden="true"><Icon name="arrow-up-right" /></span>
      )}
    </Tag>
  );
}

// A note's private video (Le Dot). Only its first frame loads until it's played.
// Dragging the progress bar must not swipe the row away, so presses stay here.
// If it won't play straight from the store, it's loaded through our own site
// (api/video.js), which answers phones the way they expect. AV1 videos, which
// most phones can't play, get our own player instead (Av1Video.jsx).
function NoteVideo({ src, backup, title }) {
  const sources = [src, backup].filter(Boolean);
  const [tried, setTried] = useState(0);
  const [problem, setProblem] = useState("");
  const [av1, setAv1] = useState(false);
  const video = useRef(null);
  const current = sources[tried];
  const findKind = () => videoKind(src).catch(() => videoKind(backup)).catch(() => "");
  // Known not to play AV1? Then look at the file now, not after the device gave up.
  useEffect(() => {
    if (!src || !backup || document.createElement("video").canPlayType('video/mp4; codecs="av01.0.04M.08"')) return;
    let gone = false;
    findKind().then((kind) => { if (!gone && kind.startsWith("AV1")) setAv1(true); });
    return () => { gone = true; };
  }, [src]);
  const onError = async () => {
    const kind = backup ? await findKind() : "";
    if (kind.startsWith("AV1")) return setAv1(true);
    if (tried < sources.length - 1) return setTried(tried + 1);
    // Does the file arrive? Then it's the format this device can't play.
    const status = backup ? await fetch(backup, { headers: { Range: "bytes=0-1" } }).then((r) => r.status, () => 0) : 0;
    setProblem(status === 206
      ? `This device can't play this kind of video (${kind || "unknown kind"}).`
      : status === 403 ? "This video's link has expired. Reload the page to watch it."
      : `The video can't load right now${status ? ` (error ${status})` : ""}. Reload the page to try again.`);
  };
  // Leaving full screen turns the sound off again (iPhones have their own event for it)
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const mute = () => { if (document.fullscreenElement !== el) el.muted = true; };
    el.addEventListener("fullscreenchange", mute);
    el.addEventListener("webkitendfullscreen", mute);
    return () => { el.removeEventListener("fullscreenchange", mute); el.removeEventListener("webkitendfullscreen", mute); };
  }, [current, av1, problem]);
  // It can fail before the row is on the page, when onError isn't heard yet
  useEffect(() => { if (video.current?.error) onError(); }, [current]);
  if (!current || problem) return <span className="link-note">{problem || "The video can't load right now. Reload the page to try again."}</span>;
  if (av1) return <Suspense fallback={<span className="link-note">Loading video…</span>}><Av1Video links={sources} title={title} onProblem={setProblem} /></Suspense>;
  return (
    <video
      key={current}
      ref={video}
      className="note-video"
      src={`${current}#t=0.001`}   // iPhones show a blank box without a start time
      aria-label={`Video: ${title}`}
      controls
      muted
      playsInline
      preload="metadata"
      onPointerDown={(e) => e.stopPropagation()}
      onError={onError}
    />
  );
}

// Chips that switch between the tabs of a locked folder
export function TabChips({ tabs, active, onChange }) {
  return (
    <div className="chips" role="group" aria-label="Filter">
      {tabs.map((tab) => (
        <button key={tab.id} type="button" className="chip" aria-pressed={tab === active} onClick={() => onChange(tab)}>
          {tab.name}
        </button>
      ))}
    </div>
  );
}

// A search box for one list
export function ListSearch({ label, value, onChange }) {
  return (
    <label className="search list-search">
      <Icon name="search" />
      <input
        type="search"
        autoComplete="off"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") onChange(""); }}
      />
    </label>
  );
}

// "Nothing here" message: a faded stack of cards, a title, a line of text
// and an optional button. `icon` puts a small icon in the front card.
export function EmptyState({ title, text, icon, action }) {
  return (
    <div className="empty">
      <div className="empty-art" aria-hidden="true">
        <div className="empty-card empty-card-back2" />
        <div className="empty-card empty-card-back1" />
        <div className="empty-card">
          <span className="empty-square">{icon && <Icon name={icon} />}</span>
          <span className="empty-lines"><span /><span /></span>
        </div>
      </div>
      <h3 className="empty-title">{title}</h3>
      {text && <p className="empty-text">{text}</p>}
      {action && (
        <button className="btn btn-ghost empty-action" onClick={action.onClick}>
          {action.icon && <Icon name={action.icon} />}
          {action.label}
        </button>
      )}
    </div>
  );
}

// Grey placeholder cards, shown only if cards take a while to load
export function Skeleton({ sections, gallery }) {
  const count = useGalleryColumns();
  return Array.from({ length: sections }, (_, s) => (
    <section className="section" aria-hidden="true" key={s}>
      <div className="skeleton skeleton-title" />
      {gallery ? (
        <div className="masonry">
          {Array.from({ length: count }, (_, c) => (
            <div className="masonry-col" key={c}>
              {[320, 420, 260, 380, 300, 360, 280, 400].filter((_, i) => i % count === c).map((h, i) => (
                <div className="skeleton" style={{ height: h }} key={i} />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="grid">
          {Array.from({ length: 4 }, (_, i) => (
            <div className="card skeleton-card" key={i}>
              <div className="skeleton card-thumb" />
              <div className="skeleton skeleton-line" />
            </div>
          ))}
        </div>
      )}
    </section>
  ));
}
