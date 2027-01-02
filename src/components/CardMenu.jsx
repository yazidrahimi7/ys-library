/*
  RIGHT-CLICK MENU for cards, list rows and gallery images (long press on
  phones and tablets). After shadcn's Context Menu, as listed on 21st.dev,
  built on Radix. Retake and Delete ask for your password once (see App.jsx).

  One menu serves the whole page: anything inside `area` with a
  data-card="<id>" opens it. (A menu per card made the page slow.)
*/
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import * as Menu from "@radix-ui/react-context-menu";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";
import { displayTitle } from "../lib/cards.js";
import { haptic } from "../lib/haptics.js";

const LONG_PRESS_MS = 500;   // like iOS
const MOVED = 10;   // px: more than this is a scroll, not a long press

export default function CardMenu({ area, cards, retaking, onRetake, onRemove }) {
  const toast = useToast();
  const trigger = useRef(null);
  const spot = useRef(null);          // the card the menu belongs to
  const [item, setItem] = useState(null);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;

  useEffect(() => {
    const root = area.current;
    let press = null;
    let swallowUntil = 0;
    let held = null;
    const letGo = () => { const el = held; held = null; if (el) setTimeout(() => el.classList.remove("is-held"), 120); };

    const openAt = (el, x, y) => {
      const found = cardsRef.current.find((c) => c.id === el.dataset.card);
      if (!found) return false;
      spot.current?.removeAttribute("data-menu");
      spot.current = el;
      flushSync(() => setItem(found));
      trigger.current.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
      el.setAttribute("data-menu", "open");
      return true;
    };
    const cancel = () => { clearTimeout(press?.timer); press = null; };

    const onContextMenu = (e) => {
      const el = e.target.closest("[data-card]");
      if (!el) return;
      // Android also sends this after a long press that already opened the menu
      if (e.timeStamp < swallowUntil) return e.preventDefault();
      const r = el.getBoundingClientRect();
      // The keyboard's menu key has no position: use the card's corner
      const byKey = e.clientX === 0 && e.clientY === 0;
      cancel();
      if (openAt(el, byKey ? r.left + 24 : e.clientX, byKey ? r.top + 24 : e.clientY)) e.preventDefault();
    };
    const onDown = (e) => {
      cancel();
      const el = e.pointerType !== "mouse" && e.isPrimary && e.target.closest("[data-card]");
      if (!el) return;
      const { clientX: x, clientY: y } = e;
      press = { x, y, timer: setTimeout(() => {
        press = null;
        if (!openAt(el, x, y)) return;
        swallowUntil = performance.now() + 1500;
        haptic("press");
        // iPhones only tick when the finger lifts as a tap, so the card must
        // still feel that lift under the open menu (see .is-held in styles.css)
        held = el;
        el.classList.add("is-held");
      }, LONG_PRESS_MS) };
    };
    const onMove = (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVED) cancel(); };
    // Lifting the finger after a long press must not also open the website
    const onClick = (e) => {
      if (e.timeStamp >= swallowUntil || !e.isTrusted) return;
      if (e.target.closest(".haptic")) {
        // iPhone: let the label flip its switch (the tick). That alone doesn't
        // follow the link, as the page never hears this click. The switch then
        // gets a click of its own, so keep swallowing for a moment.
        if (e.target.matches("input")) swallowUntil = 0;
        else e.stopPropagation();
        return;
      }
      swallowUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    };

    root.addEventListener("contextmenu", onContextMenu);
    root.addEventListener("pointerdown", onDown);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerup", cancel);
    root.addEventListener("pointercancel", cancel);
    root.addEventListener("click", onClick, true);
    window.addEventListener("touchend", letGo);
    window.addEventListener("touchcancel", letGo);
    return () => {
      window.removeEventListener("touchend", letGo);
      window.removeEventListener("touchcancel", letGo);
      cancel();
      root.removeEventListener("contextmenu", onContextMenu);
      root.removeEventListener("pointerdown", onDown);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerup", cancel);
      root.removeEventListener("pointercancel", cancel);
      root.removeEventListener("click", onClick, true);
    };
  }, [area]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(item.url);
      toast("Link copied");
    } catch {
      toast("Couldn't copy the link", { error: true });
    }
  };
  // Same as clicking the image
  const view = () => { const el = spot.current; (el.querySelector("a, button") || el).click(); };

  return (
    <Menu.Root onOpenChange={(open) => { if (!open) spot.current?.removeAttribute("data-menu"); }}>
      <Menu.Trigger ref={trigger} hidden />
      {item && (
        <Menu.Portal>
          <Menu.Content className="menu" collisionPadding={12} aria-label={displayTitle(item.title)}>
            {item.url ? (
              <>
                <Menu.Item className="menu-item" asChild>
                  <a href={item.url} target="_blank" rel="noopener"><Icon name="arrow-up-right" /> Visit website</a>
                </Menu.Item>
                <Menu.Item className="menu-item" onSelect={copyLink}><Icon name="copy" /> Copy link</Menu.Item>
              </>
            ) : item.thumbnail && (
              <Menu.Item className="menu-item" onSelect={view}><Icon name="maximize-2" /> View image</Menu.Item>
            )}
            {(item.url || item.thumbnail) && <Menu.Separator className="menu-line" />}
            {/* Only where there's a picture: not for uploads or list rows */}
            {item.url && spot.current?.classList.contains("card") && (
              <>
                <Menu.Item className="menu-item" disabled={retaking.has(item.id)} onSelect={() => onRetake(item, "retake")}>
                  <Icon name="camera" /> {retaking.has(item.id) ? "Working…" : "Retake screenshot"}
                </Menu.Item>
                {/* The picture WhatsApp shows for the link */}
                <Menu.Item className="menu-item" disabled={retaking.has(item.id)} onSelect={() => onRetake(item, "preview")}>
                  <Icon name="share" /> Use social preview
                </Menu.Item>
              </>
            )}
            <Menu.Item className="menu-item is-danger" onSelect={() => onRemove(item)}><Icon name="trash" /> Delete</Menu.Item>
          </Menu.Content>
        </Menu.Portal>
      )}
    </Menu.Root>
  );
}
