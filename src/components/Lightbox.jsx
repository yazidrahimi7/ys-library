/*
  IMAGE VIEWER — one gallery image enlarged, with previous / next. Pinch or double-tap to
  zoom (src/lib/useZoom.js).
*/
import { useEffect, useRef, useState } from "react";
import { displayTitle } from "../lib/cards.js";
import { useDialog } from "../lib/useDialog.js";
import { useZoom } from "../lib/useZoom.js";
import Icon from "./Icon.jsx";

export default function Lightbox({ viewer, onChange, onClose }) {
  const ref = useRef(null);
  const figure = useRef(null);
  const picture = useRef(null);
  const open = Boolean(viewer);
  useDialog(ref, open, onClose);

  // Focus the image, not the ✕ (which would show a focus ring)
  useEffect(() => { if (open) figure.current?.focus(); }, [open]);

  // Le Mage images have a small preview: show it until the original is in
  const [ready, setReady] = useState("");

  // Keep showing the last image while the viewer fades out
  const last = useRef(null);
  if (viewer) last.current = viewer;
  const shown = viewer || last.current;
  const items = shown?.items || [];
  const n = items.length;
  const index = n ? ((shown.index % n) + n) % n : 0;   // wrap around at either end
  const item = items[index];
  const full = item?.full || item?.thumbnail;
  const waiting = Boolean(item) && full !== item.thumbnail && ready !== full;
  useEffect(() => {
    if (!open || !waiting) return;
    const img = new Image();
    const done = () => setReady(full);
    img.src = full;
    img.decode().then(done, () => {});   // if it fails, the preview stays
  }, [open, waiting, full]);

  const blocksClick = useZoom(figure, picture, open, item?.id);
  const go = (i) => onChange({ items, index: ((i % n) + n) % n });

  return (
    <dialog
      className={"lightbox" + (n < 2 ? " is-single" : "")}
      ref={ref}
      aria-label="Image viewer"
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") go(index - 1);
        if (e.key === "ArrowRight") go(index + 1);
      }}
      // Clicking the dark area around the image closes it
      onClick={(e) => {
        if (blocksClick()) return;   // zoomed in, or the end of a drag
        if (e.target === ref.current || e.target === figure.current) onClose();
      }}
    >
      <button className="icon-btn lightbox-close" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      <button className="icon-btn lightbox-nav lightbox-prev" aria-label="Previous image" onClick={() => go(index - 1)}><Icon name="chevron-left" /></button>
      <figure className="lightbox-figure" data-grow tabIndex={-1} ref={figure}>
        {item && <img ref={picture} draggable={false} className={waiting ? "is-preview" : undefined} src={waiting ? item.thumbnail : full} alt={displayTitle(item.title)} />}
        <figcaption>
          {/* Gallery images show only their tags (their title is just an automatic
              "Screenshot <date>", or "Image <date>" in _archive); anything else shows its title and description */}
          {item?.tags?.length ? (
            <div className="tag-list">{item.tags.map((t) => <span className="tag" key={t}>{t}</span>)}</div>
          ) : item?.url || (item?.types.includes("_archive") && !/^Image \d{4}-/.test(item.title)) ? (
            [displayTitle(item.title), item.description].filter(Boolean).join(" — ")
          ) : null}
        </figcaption>
      </figure>
      <button className="icon-btn lightbox-nav lightbox-next" aria-label="Next image" onClick={() => go(index + 1)}><Icon name="chevron-right" /></button>
    </dialog>
  );
}
