/*
  RIGHT-CLICK MENU on cards, list rows and gallery images (long press on
  phones and tablets). After shadcn's Context Menu, as listed on 21st.dev,
  built on Radix. Delete asks for your password once (see App.jsx).
*/
import { createContext, useContext, useRef } from "react";
import * as Menu from "@radix-ui/react-context-menu";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";
import { displayTitle } from "../lib/cards.js";

// App.jsx provides the function that removes a card
export const RemoveCardContext = createContext(null);

// `children` is the one element that opens the menu. `onView` is for images.
export default function CardMenu({ item, onView, children }) {
  const onRemove = useContext(RemoveCardContext);
  const toast = useToast();
  const isOpen = useRef(false);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(item.url);
      toast("Link copied");
    } catch {
      toast("Couldn't copy the link", { error: true });
    }
  };

  return (
    <Menu.Root onOpenChange={(open) => { isOpen.current = open; }}>
      <Menu.Trigger
        asChild
        // Lifting the finger after a long press must not also open the website
        onClickCapture={(e) => { if (isOpen.current) { e.preventDefault(); e.stopPropagation(); } }}
      >
        {children}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" collisionPadding={12} aria-label={displayTitle(item.title)}>
          {item.url ? (
            <>
              <Menu.Item className="menu-item" asChild>
                <a href={item.url} target="_blank" rel="noopener"><Icon name="arrow-up-right" /> Visit website</a>
              </Menu.Item>
              <Menu.Item className="menu-item" onSelect={copyLink}><Icon name="copy" /> Copy link</Menu.Item>
            </>
          ) : (
            <Menu.Item className="menu-item" onSelect={onView}><Icon name="maximize-2" /> View image</Menu.Item>
          )}
          {onRemove && (
            <>
              <Menu.Separator className="menu-line" />
              <Menu.Item className="menu-item is-danger" onSelect={() => onRemove(item)}><Icon name="trash" /> Delete</Menu.Item>
            </>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
