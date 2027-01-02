/*
  ============================================================
  CONFIG — edit this file to change the site's text and categories.
  ============================================================

  - Add / rename / remove categories in `groups` below.
  - A category's `name` must match a "type" tag in the Notion database
    exactly (e.g. "Web"), or its cards won't show up there.
  - `alsoTag`: a second "type" tag whose cards show in the category too (cards
    tagged "Learn" in Notion show under UX).
  - `id` is used in the page address (#web). Keep it short, lowercase,
    no spaces.
  - `open: true` shows a group expanded when the page loads (one at a time).
  - `locked: true` makes a private folder: double-click to open, then enter
    the 6-digit PIN (see api/archive.js). Its cards show as a list.
  - `tabs`: the filter chips inside a locked folder; the first is the default.
    A tab's `name` is also its "type" tag in Notion (not for the first), and
    must be in ARCHIVE_TABS in lib/notion.js. `images: true` makes it a gallery
    of images, saved as they are and kept private in Notion. `notes: true` makes its form ask
    for a name and description, and gives it a search box.
  - `layout: "gallery"` shows the category as an image gallery (masonry)
    instead of website cards, and its Submit button becomes an Upload
    button (see api/upload.js — only you can upload, with your password).
*/

const config = {
  siteName: "Library",

  searchPlaceholder: 'Try "dark designs"',

  // Cards with this "type" tag in Notion appear in the Featured section
  // at the top of the "All" page. (It isn't a sidebar category.)
  featuredTag: "Featured",

  // Cards with this "type" tag in Notion appear as a list at the very
  // bottom of the "All" page, under this heading. (Not a sidebar category.)
  moreTag: "More",
  moreHeading: "More",

  // The card at the bottom of the sidebar
  promo: {
    heading: "Have a nice idea?",
    text: "Submit here",
  },

  groups: [
    {
      name: "Inspiration",
      open: true,
      categories: [
        { id: "web", name: "Web" },
        { id: "mobile", name: "Mobile" },
        { id: "landing-pages", name: "Landing pages" },
        { id: "video", name: "Video" },
        { id: "portfolio", name: "Portfolio" },
        { id: "screenshots", name: "Screenshots", layout: "gallery" },
      ],
    },
    {
      name: "Design",
      categories: [
        { id: "colors", name: "Colors" },
        { id: "icons", name: "Icons" },
        { id: "typography", name: "Typography" },
        { id: "branding", name: "Branding" },
      ],
    },
    {
      name: "Tools & resource",
      categories: [
        { id: "tools", name: "Tools & resources" },
        { id: "figma", name: "Figma" },
        { id: "framer", name: "Framer" },
        { id: "ai", name: "AI" },
      ],
    },
    {
      name: "Build",
      categories: [
        { id: "development", name: "Development" },
        { id: "design-system", name: "Design system" },
      ],
    },
    {
      name: "Learn",
      categories: [{ id: "ux", name: "UX", alsoTag: "Learn" }],
    },
    {
      name: "Others",
      categories: [
        { id: "others", name: "Others" },
        {
          id: "archive",
          name: "_archive",
          locked: true,
          tabs: [
            { id: "social", name: "Social media" },
            { id: "le-mage", name: "Le Mage", images: true },
            { id: "le-dot", name: "Le Dot", notes: true },
          ],
        },
      ],
    },
  ],
};

export default config;
export const allCategories = config.groups.flatMap((g) => g.categories);
export const isGallery = (cat) => cat?.layout === "gallery";
export const isLocked = (cat) => cat?.locked === true;
