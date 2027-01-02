/*
  ============================================================
  NOTION — talks to the "library CMS" database.
  ============================================================
  Used by:
    - api/cards.js            (live cards, on Vercel)
    - api/submit.js           (visitor submissions, on Vercel)
    - api/thumb.js            (card images + automatic screenshots, on Vercel)
    - scripts/sync-notion.mjs (manual, saves data/cms.json)
*/

// Notion column names — change these if you rename a column in Notion.
// Required: title, url, type, Published. The rest are optional — if a column
// is missing, it's simply treated as empty.
export const PROPS = {
  title: "title",
  url: "url",
  thumbnail: "thumbnail",
  description: "description",
  type: "type",
  published: "Published",
  order: "order",             // optional Number column: 1 = first
  tags: "tags",               // optional multi-select: free-form tags (gallery uploads)
  screenshot: "screenshot",   // optional, old "Files & media" column, only read to move images to GitHub
};

const NOTION_VERSION = "2022-06-28";

// Rows with this "type" tag are private: they're only sent to the browser by
// api/archive.js after the right PIN, never by /api/cards, data/cms.json or
// the screenshot tools (screenshots are saved in a public GitHub repo).
// Must match the locked category's `name` in js/config.js.
export const ARCHIVE_TAG = "_archive";

// The extra tabs inside _archive. Each is also a "type" tag, next to ARCHIVE_TAG;
// rows with neither are in the first tab. Must match `tabs` in src/config.js.
// A row with one of these tags is private even if ARCHIVE_TAG was forgotten.
export const ARCHIVE_TABS = ["Le Mage", "Le Dot"];
// Tabs whose notes can have a video (see lib/videos.js)
export const VIDEO_TABS = ["Le Dot"];
// Tabs whose names and descriptions are scrambled in Notion (see lib/secret.js).
// None: switched off. To switch it on, add "Le Dot" here and ARCHIVE_KEY in Vercel.
export const SECRET_TABS = [];
const PRIVATE_TAGS = [ARCHIVE_TAG, ...ARCHIVE_TABS].map((t) => t.toLowerCase());

// Cards removed on the site get this "type" tag (see api/card.js). They stay in
// Notion, but never show on the site and don't count as duplicates.
export const DELETE_TAG = "delete";
const hasDeleteTag = (types) => types.some((t) => t.toLowerCase() === DELETE_TAG);

const hasArchiveTag = (types) => types.some((t) => PRIVATE_TAGS.includes(t.toLowerCase()));

// Send one request to the Notion API and return the JSON reply.
async function notion(path, { token, method = "GET", body } = {}) {
  if (!token) throw new Error("Missing NOTION_TOKEN");
  const res = await fetch(`https://api.notion.com/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Notion API ${res.status}: ${await res.text()}`);
  return res.json();
}

/* ---------- Reading cards ---------- */

// Returns every published card — without the private _archive rows, unless
// `archived` is true (then only those). Sorting (⭐ first, "order", newest) happens
// on the page in js/app.js — not here, because asking Notion to sort by a
// column that doesn't exist makes the whole request fail.
export async function fetchPublishedCards({ token, databaseId }, { archived = false } = {}) {
  if (!databaseId) throw new Error("Missing NOTION_DATABASE_ID");

  const pages = [];
  let cursor;
  do {
    const data = await notion(`databases/${databaseId}/query`, {
      token,
      method: "POST",
      body: {
        filter: { property: PROPS.published, checkbox: { equals: true } },
        start_cursor: cursor,
        page_size: 100,
      },
    });
    pages.push(...data.results);
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);

  const cards = pages.map(archived ? toArchiveCard : toCard).filter((c) => hasArchiveTag(c.types) === archived && !hasDeleteTag(c.types));
  // Archive rows may have just a title or just a link. Other cards need a
  // title and a link (website cards), an image (uploaded screenshots) or a
  // description (notes, listed under "More" in their category).
  return archived
    ? cards.filter((c) => c.title || c.url || c.thumbnail)
    : cards.filter((c) => c.title && (c.url || c.thumbnail || c.description));
}

function toCard(page) {
  const p = page.properties;
  return {
    id: page.id,
    title: plainText(p[PROPS.title]),
    url: readLink(p[PROPS.url]),
    // A submitted image waits in the page cover; api/thumb.js moves it to GitHub
    thumbnail: readLink(p[PROPS.thumbnail]) || (coverFile(page) && `/api/thumb?id=${page.id}`),
    description: plainText(p[PROPS.description]),
    types: (p[PROPS.type]?.multi_select || []).map((t) => t.name),
    tags: (p[PROPS.tags]?.multi_select || []).map((t) => t.name),
    order: p[PROPS.order]?.number ?? null,
    createdAt: page.created_time,
  };
}

// The link (good for an hour) to an image uploaded as the row's page cover
const coverFile = (page) => page.cover?.file?.url || "";

// Private images are the row's page cover in Notion, with a small preview as its
// page icon (see createArchiveImage). `thumbnail` is the preview, `full` the
// original. The links Notion gives for them only work for an hour.
function toArchiveCard(page) {
  const card = toCard(page);
  const full = page.cover?.file?.url || page.cover?.external?.url || card.thumbnail;
  return { ...card, full, thumbnail: (full && page.icon?.file?.url) || full };
}

function plainText(prop) {
  const parts = prop?.title || prop?.rich_text || [];
  return parts.map((p) => p.plain_text).join("").trim();
}

// A link from a URL column (or a text column). Adds "https://" when it's
// missing — e.g. "dafont.com" → "https://dafont.com" — otherwise the browser
// treats it as a page on this site.
function readLink(prop) {
  const value = (prop?.type === "url" ? prop.url || "" : plainText(prop)).trim();
  if (!value) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value.replace(/^\/+/, "")}`;
}

/* ---------- Finding duplicates (see lib/duplicates.js) ---------- */

// Every row with a link, published or not — but never the private _archive rows.
// With `host` ("example.com"), only rows whose link contains it.
export async function fetchLinkRows({ token, databaseId }, host = "") {
  if (!databaseId) throw new Error("Missing NOTION_DATABASE_ID");
  const rows = [];
  let cursor;
  do {
    const data = await notion(`databases/${databaseId}/query`, {
      token,
      method: "POST",
      body: {
        filter: { property: PROPS.url, url: host ? { contains: host } : { is_not_empty: true } },
        start_cursor: cursor,
        page_size: 100,
      },
    });
    for (const page of data.results) {
      rows.push({ ...toCard(page), published: page.properties[PROPS.published]?.checkbox === true });
    }
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);
  return rows.filter((r) => !hasArchiveTag(r.types) && !hasDeleteTag(r.types));
}

// Moves a row to Notion's trash (it can be restored there).
export async function trashRow({ token }, pageId) {
  await notion(`pages/${pageId}`, { token, method: "PATCH", body: { archived: true } });
}

/* ---------- Submissions ---------- */

// The tag names in the "type" column, e.g. ["Web", "Mobile", ...].
// Submissions may only use these, so visitors can't create new tags.
export async function fetchTypeNames({ token, databaseId }) {
  const db = await notion(`databases/${databaseId}`, { token });
  return (db.properties[PROPS.type]?.multi_select?.options || []).map((o) => o.name);
}

// Adds a new row with "Published" unchecked, so you can review it first.
export async function createSubmission({ token, databaseId }, s) {
  const text = (content) => [{ type: "text", text: { content } }];
  const properties = {
    [PROPS.title]: { title: text(s.title) },
    [PROPS.url]: { url: s.url || null },
    [PROPS.description]: { rich_text: s.description ? text(s.description) : [] },
    [PROPS.type]: { multi_select: s.types.map((name) => ({ name })) },
    [PROPS.published]: { checkbox: false },
  };
  if (s.thumbnail) properties[PROPS.thumbnail] = { url: s.thumbnail };
  const cover = s.image && await uploadFile(token, s.image.bytes, s.image.contentType);

  await notion("pages", {
    token,
    method: "POST",
    body: { parent: { database_id: databaseId }, ...(cover && { cover }), properties },
  });
}

// Adds an uploaded image (see api/upload.js) as a published row with no link.
// Returns the card in the same shape as fetchPublishedCards.
export async function createImageRow({ token, databaseId }, { title, tags, type, imageUrl }) {
  const text = (content) => [{ type: "text", text: { content } }];
  const page = await notion("pages", {
    token,
    method: "POST",
    body: {
      parent: { database_id: databaseId },
      properties: {
        [PROPS.title]: { title: text(title) },
        [PROPS.type]: { multi_select: [{ name: type }] },
        [PROPS.tags]: { multi_select: tags.map((name) => ({ name })) },
        [PROPS.thumbnail]: { url: imageUrl },
        [PROPS.published]: { checkbox: true },
      },
    },
  });
  return {
    id: page.id,
    title,
    url: "",
    thumbnail: imageUrl,
    description: "",
    types: [type],
    tags,
    order: null,
    createdAt: page.created_time,
  };
}

// Adds a private archive row (see api/archive.js): published, tagged ARCHIVE_TAG.
// `tab` is one of ARCHIVE_TABS, or "" for the first tab.
// Returns the card in the same shape as fetchPublishedCards.
export async function createArchiveRow({ token, databaseId }, { title, url, description = "", tab = "" }) {
  const types = tab ? [ARCHIVE_TAG, tab] : [ARCHIVE_TAG];
  const text = longText;
  const page = await notion("pages", {
    token,
    method: "POST",
    body: {
      parent: { database_id: databaseId },
      properties: {
        [PROPS.title]: { title: title ? text(title) : [] },
        [PROPS.url]: { url: url || null },
        [PROPS.description]: { rich_text: description ? text(description) : [] },
        [PROPS.type]: { multi_select: types.map((name) => ({ name })) },
        [PROPS.published]: { checkbox: true },
      },
    },
  });
  return {
    id: page.id,
    title,
    url,
    thumbnail: "",
    description,
    types,
    tags: [],
    order: null,
    createdAt: page.created_time,
  };
}

// Notion takes at most 2000 characters per piece of text, so split longer ones.
// (Reading joins the pieces again: see plainText.)
function longText(content) {
  return (content.match(/[\s\S]{1,1900}/g) || []).map((part) => ({ type: "text", text: { content: part } }));
}

// Replaces a row's title and description (api/archive.js scrambles old notes).
export async function setText({ token }, pageId, { title, description }) {
  await notion(`pages/${pageId}`, {
    token,
    method: "PATCH",
    body: { properties: { [PROPS.title]: { title: longText(title) }, [PROPS.description]: { rich_text: longText(description) } } },
  });
}

// Adds a private image to an _archive tab. The file is kept in Notion exactly as
// it is, NOT in the GitHub assets repo: that one is public.
// `preview` ({ bytes, contentType } or null) is a small copy for the grid.
export async function createArchiveImage({ token, databaseId }, { title, tab, bytes, contentType, preview }) {
  const [cover, icon] = await Promise.all([
    uploadFile(token, bytes, contentType),
    // Without a preview the grid simply shows the original
    preview && uploadFile(token, preview.bytes, preview.contentType).catch((err) => { console.error(err); return null; }),
  ]);
  const page = await notion("pages", {
    token,
    method: "POST",
    body: {
      parent: { database_id: databaseId },
      cover,
      ...(icon && { icon }),
      properties: {
        [PROPS.title]: { title: [{ type: "text", text: { content: title } }] },
        [PROPS.type]: { multi_select: [{ name: ARCHIVE_TAG }, { name: tab }] },
        [PROPS.published]: { checkbox: true },
      },
    },
  });
  return toArchiveCard(page);
}

// Gives an image that has none its small preview
export async function setPreview({ token }, pageId, preview) {
  const icon = await uploadFile(token, preview.bytes, preview.contentType);
  await notion(`pages/${pageId}`, { token, method: "PATCH", body: { icon } });
}

// Puts a file in Notion; returns what a page's cover or icon needs to use it
async function uploadFile(token, bytes, contentType) {
  const filename = `image.${contentType.split("/")[1]}`;
  const upload = await notion("file_uploads", { token, method: "POST", body: { filename, content_type: contentType } });
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: contentType }), filename);
  const sent = await fetch(`https://api.notion.com/v1/file_uploads/${upload.id}/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Notion-Version": NOTION_VERSION },
    body: form,
  });
  if (!sent.ok) throw new Error(`Notion API ${sent.status}: ${await sent.text()}`);
  return { type: "file_upload", file_upload: { id: upload.id } };
}

/* ---------- Screenshots (used by api/thumb.js) ---------- */

// The parts of one row that api/thumb.js needs.
export async function fetchRow({ token }, pageId) {
  const page = await notion(`pages/${pageId}`, { token });
  const p = page.properties;
  const file = p[PROPS.screenshot]?.files?.[0];
  const types = (p[PROPS.type]?.multi_select || []).map((t) => t.name);
  return {
    types,
    databaseId: (page.parent?.database_id || "").replace(/-/g, ""),
    published: p[PROPS.published]?.checkbox === true,
    archived: hasArchiveTag(types),
    title: plainText(p[PROPS.title]),
    description: plainText(p[PROPS.description]),
    url: readLink(p[PROPS.url]),
    thumbnail: readLink(p[PROPS.thumbnail]),
    // A submitted image (the page cover), or an older screenshot saved in Notion's
    // "screenshot" column. Moved to GitHub the first time the card is shown.
    oldScreenshotUrl: coverFile(page) || file?.file?.url || file?.external?.url || "",
  };
}

// Published rows with an empty "thumbnail" (for api/recapture.js).
// Returns [{ id, row }] in the same shape as fetchRow.
export async function fetchRowsWithoutThumbnail({ token, databaseId }) {
  const data = await notion(`databases/${databaseId}/query`, {
    token,
    method: "POST",
    body: {
      filter: {
        and: [
          { property: PROPS.published, checkbox: { equals: true } },
          { property: PROPS.thumbnail, url: { is_empty: true } },
        ],
      },
      page_size: 100,
    },
  });
  return data.results.map((page) => {
    const p = page.properties;
    const file = p[PROPS.screenshot]?.files?.[0];
    return {
      id: page.id,
      row: {
        title: plainText(p[PROPS.title]),
        url: readLink(p[PROPS.url]),
        oldScreenshotUrl: coverFile(page) || file?.file?.url || file?.external?.url || "",
      },
      archived: hasArchiveTag((p[PROPS.type]?.multi_select || []).map((t) => t.name)),
    };
  }).filter((r) => (r.row.url || r.row.oldScreenshotUrl) && !r.archived);   // never screenshot private rows
}

// Ticks or unticks a row's "Published" box (api/archive.js uses it to delete).
export async function setPublished({ token }, pageId, published) {
  await notion(`pages/${pageId}`, {
    token,
    method: "PATCH",
    body: { properties: { [PROPS.published]: { checkbox: published } } },
  });
}

// Removes a card from the site (adds DELETE_TAG, unticks "Published") or brings
// it back. `types` are the row's current tags; the others are kept.
export async function setRemoved({ token }, pageId, types, removed) {
  const kept = types.filter((t) => t.toLowerCase() !== DELETE_TAG);
  await notion(`pages/${pageId}`, {
    token,
    method: "PATCH",
    body: {
      properties: {
        [PROPS.type]: { multi_select: (removed ? [...kept, DELETE_TAG] : kept).map((name) => ({ name })) },
        [PROPS.published]: { checkbox: !removed },
      },
    },
  });
}

// Writes an image link into the row's "thumbnail" column.
export async function setThumbnail({ token }, pageId, url) {
  await notion(`pages/${pageId}`, {
    token,
    method: "PATCH",
    body: { properties: { [PROPS.thumbnail]: { url } } },
  });
}
