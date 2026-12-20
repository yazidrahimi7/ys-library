/*
  _ARCHIVE LIST — rows you can swipe, from Arc UI (uiarc.dev, MIT; see
  arc/LICENSE.txt). Phones and tablets: swipe left to show Delete, swipe
  far (or flick) to delete at once. Mouse: drag the row, or use its "…"
  button. Deleting unpublishes the row in Notion (see App.jsx).
*/
import { Trash2 } from "lucide-react";
import { SwipeActions, SwipeActionsRow } from "./arc/swipe-actions/swipe-actions.tsx";
import { displayTitle, domainOf } from "../lib/cards.js";

export default function ArchiveList({ items, onDelete, Row }) {
  return (
    <SwipeActions label="_archive">
      {items.map((item) => (
        <SwipeActionsRow
          key={item.id}
          label={displayTitle(item.title) || domainOf(item.url) || "Untitled"}
          trailing={[{ label: "Delete", icon: <Trash2 size={18} />, tone: "danger", onSelect: () => onDelete(item) }]}
        >
          <Row item={item} bare />
        </SwipeActionsRow>
      ))}
    </SwipeActions>
  );
}
