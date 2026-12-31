/*
  CARDS — website cards, the image gallery (masonry), link lists, the
  "nothing here" message and the loading skeleton.
*/
import { lazy, Suspense, useEffect, useState } from "react";
import { displayTitle, domainOf } from "../lib/cards.js";
import Icon from "./Icon.jsx";
import CardMenu from "./CardMenu.jsx";
// _archive's swipe list only loads once the folder is opened (it brings
// its own libraries, which the rest of the site doesn't need)
const ArchiveList = lazy(() => import("./ArchiveList.jsx"));

// Show each card's Notion "description" under its title (hidden for now)
const SHOW_DESCRIPTION = false;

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
  const view = () => {
    const images = list.filter((c) => !c.url);
    onOpenImage(images, images.indexOf(item));
  };
  const linkProps = item.url
    ? { href: item.url, target: "_blank", rel: "noopener" }
    : { href: "#", onClick: (e) => { e.preventDefault(); view(); } };

  return (
    <CardMenu item={item} onView={view}>
    <article className="card">
      {/* The Notion "thumbnail" link, or an automatic screenshot (api/thumb.js) */}
      <div className="card-frame">
        <LazyImage className="card-thumb" src={item.thumbnail || `/api/thumb?id=${encodeURIComponent(item.id)}`} />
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
      {SHOW_DESCRIPTION && item.description && <p className="card-desc">{item.description}</p>}
    </article>
    </CardMenu>
  );
}

export function CardGrid({ cards, onOpenImage }) {
  return (
    <div className="grid">
      {cards.map((c, i) => <Card key={`${c.id}-${i}`} item={c} list={cards} onOpenImage={onOpenImage} />)}
    </div>
  );
}

// An image that shimmers until it loads, and becomes a grey box if it fails
export function LazyImage({ className, src, alt = "" }) {
  const [state, setState] = useState("loading");
  useEffect(() => setState("loading"), [src]);
  if (state === "failed") return <div className={className} />;
  return (
    <img
      className={className + (state === "loading" ? " is-loading" : "")}
      src={src}
      alt={alt}
      loading="lazy"
      onLoad={() => setState("loaded")}
      onError={() => setState("failed")}
    />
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
export function Masonry({ items, onOpenImage }) {
  const count = useGalleryColumns();
  const columns = Array.from({ length: count }, () => []);
  items.forEach((item, i) => columns[i % count].push([item, i]));
  return (
    <div className="masonry">
      {columns.map((col, c) => (
        <div className="masonry-col" key={c}>
          {col.map(([item, i]) => (
            <CardMenu item={item} onView={() => onOpenImage(items, i)} key={`${item.id}-${i}`}>
              <button className="shot" aria-label={`View ${displayTitle(item.title)}`} onClick={() => onOpenImage(items, i)}>
                <LazyImage className="shot-img" src={item.thumbnail} />
              </button>
            </CardMenu>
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
      {items.map((item, i) => (
        <CardMenu item={item} key={`${item.id}-${i}`}><LinkRow item={item} /></CardMenu>
      ))}
    </div>
  );
}

// `rest` carries what the right-click menu adds to the row
function LinkRow({ item, bare = false, ...rest }) {
  // Archive rows may have no link: then the row is plain text.
  // Inside a swipe row ("bare") the swipe row draws the padding and lines,
  // and the link can't be dragged (so a mouse drag swipes instead).
  const Tag = item.url ? "a" : "div";
  const linkProps = item.url ? { href: item.url, target: "_blank", rel: "noopener", draggable: false } : {};
  return (
    <Tag className={"link-row" + (bare ? " is-bare" : "")} {...linkProps} {...rest}>
      <span className="link-icon">{item.url ? <Favicon url={item.url} /> : <Icon name="type" />}</span>
      <span className="link-text">
        <span className="link-title">{displayTitle(item.title) || domainOf(item.url)}</span>
        {item.url && <span className="link-domain">{domainOf(item.url)}</span>}
      </span>
      {item.url && (
        <span className="link-arrow" aria-hidden="true"><Icon name="arrow-up-right" /></span>
      )}
    </Tag>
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
