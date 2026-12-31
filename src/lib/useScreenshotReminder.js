/*
  SCREENSHOT REMINDER — a toast when many cards are waiting for a picture:
  "105 websites need a screenshot. Run npm run screenshots".
  Only for you: it shows in browsers where the upload password is saved.
  Dismissing it hides it until tomorrow, or until many more are added.
*/
import { useEffect, useRef } from "react";
import { savedPassword } from "./cards.js";

const REMIND_ABOVE = 10;                 // remind when more than this many wait
const KEY = "screenshotReminder";        // { day, count } when last dismissed

const today = () => new Date().toDateString();
function dismissed() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}

export function useScreenshotReminder(cards, toast) {
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current || !cards.length || !savedPassword()) return;
    checked.current = true;
    const waiting = cards.filter((c) => c.url && !c.thumbnail);
    if (waiting.length <= REMIND_ABOVE) return;

    // Leave out websites that can't be photographed (see lib/skipped.js)
    fetch("/api/quota")
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then(({ skipped = [] }) => {
        const count = waiting.filter((c) => !skipped.includes(c.id)).length;
        const last = dismissed();
        if (count <= REMIND_ABOVE || (last.day === today() && count <= last.count + REMIND_ABOVE)) return;
        toast(`${count} websites need a screenshot. Run “npm run screenshots” on your computer.`, {
          icon: "camera",
          stay: true,
          onDismiss: () => { try { localStorage.setItem(KEY, JSON.stringify({ day: today(), count })); } catch {} },
        });
      });
  }, [cards, toast]);
}
