# 11ty Content Tools

Site-configurable content wizards and Eleventy build helpers. Events, Basic News, Blog and Products share one utility, persistence layer and gallery.

The utility runs independently of the SCMS app and engine. It writes ordinary Markdown with YAML front matter and local image files. The website keeps its content, configuration and presentation. Public builds import `11ty-content-tools/eleventy`, which imports no authoring server, image processor or SCMS code.

For contributor forms to send out, download the [complete contributor pack](contributor-templates.zip) or use the individual [Word and plain-text submission templates](contributor-templates/README.md). The [intake guide](docs/contributor-intake.md) explains how completed forms become validated content drafts.

For reusable public templates, listings and CSS, see [Public content templates](docs/frontend.md). For document-and-image entry through agents, see [Agent assisted content entry](docs/agent-authoring.md).

For the implemented OCA editorial integration and its verification plan, including sample entries in all four tools, see [OCA editorial integration plan](docs/oca-editorial-integration-plan.md).

For the Events and Blog storage model, template integration and a CSS starting point, see [Events and Blog site guide](docs/events-and-blog.md).

## Try the content wizards

From this repository, with Node 22 or newer:

```sh
npm ci
npm start
```

The service opens on a landing page with a grid of cards. Each card has a heading, a short description and a button. Events, Basic News, Blog and Products open the corresponding form.

Each form has **Back to tools** navigation and a **Content type** selector, except when it is opened by a link that ends its query with `embedded=1` (SCMS does this, showing each form beside its own list): the form then has no title, no choice of type, nowhere to go back to, and no Find records, Existing item or Load: the link has chosen and loaded the entry. Leaving unsaved edits asks before discarding them. All tools share the same service and site preview.

**The form as a module.** The form is `public/form/form.mjs`: `mountForm(host, { transport, embedded, inPage, onLoaded, onDirty, onSaved, onError })` puts it in any element and gives back `{ open({ collection, slug }), isDirty(), isBusy(), mayLeave(), canLeave(), leave(), error(e), meta }`. It reaches the tool only through `transport.request(path, { body, as })` (`public/form/transport.mjs` is the package's own, with its key; SCMS gives it one of its own), and tells the page what happens: a tool opened, unsaved text appearing or going, an entry saved, archived or restored (`onSaved({ kind, collection, slug, title, status, date, url, draft })`). All of its rules are under `.ct-form` (`public/form/form.css`, at the weight they would have without it), so it reaches nothing of the page around it. `public/index.html` and `public/app.js` are the package's own page around it: the header, the list of tools, the choice of tool and the way back. A page without `embedded=1` is the whole page; with it, the form alone.

**For SCMS.** `11ty-content-tools/scms` is what SCMS's editor loads from the site's installed package: `describe(root)` (the tools and their words, with an `apiVersion`), `read(root, { op, collection, … })`, `plan(root, { op, collection, body })` (a save, an archive or a restore, answered as `{ result, writes }`: the files as they would be after, `{ path, before, after }` with text as strings, images as bytes and `after` null for a file that goes; nothing is written and no lock is taken), `entries(root)` (the entries of every set-up tool, with their status and address) and `moveToolEntries(root, tool, to, from)` (the writes that put a tool's entries under the address of the page that lists them). SCMS commits the plans itself; the package's own server (`content-tools serve`) commits them with its own journal.

**Markdown editor.** The Markdown fields (the content of an entry) are written in [OverType](https://github.com/panphora/overtype) (MIT, `public/vendor/overtype.min.js`), which shows the Markdown as it is typed. Its toolbar has bold, italic, code, links (to a page of the site, as `/about/`, or to another site), two heading levels, lists, a quote and a preview, and no image or file button; an image pasted or dropped into it is not taken, and a text that adds an image (`![alt](address)` or an `<img>` tag) is refused when it is saved ("Images are not added in the text. Add them with the image fields."), while an entry that already has some can still be saved. Images belong to the Images step. The page's security rules allow inline styles for it; scripts stay limited to the page's own files.

For a direct form link, use `npm run events`, `npm run news`, `npm run blog` or `npm run products`. The standalone CLI accepts `content-tools --site <folder>` (or `content-tools serve --site <folder>`) for the landing page, and `content-tools events|basic-news|blog|products --site <folder>` for a named form. The alias `news` also selects Basic News. Direct `?collection=events`, `?collection=news` `?collection=blog` and `?collection=products` links continue to work within the local session. Adding `&slug=<name>` (for example `?collection=events&slug=summer-fair`) opens that item for editing, as choosing it in **Existing item** and pressing **Load** does; a name that no item has is said in an error, and the form stays blank.

Open the local URL printed by the command. Its fragment identifies this utility session. The included template-review event is explicitly fictional and starts as a draft. New items are drafts by default. Saving writes to the included example site; it does not deploy anything.

In another terminal, to build and watch the example, including drafts:

```sh
npm run dev:example
```

The preview uses port 8080. The utility starts no site builder of its own. If the desktop app already supplies a preview, set `previewUrl` to that address instead and run only the utility.

For a clean public example build, stop the preview and run:

```sh
npm run build:example
```

The example remains in `examples/events/` and now supports all four types. Public output is `examples/events/dist/`. Draft and future-publication pages are excluded. The build writes a separate RSS feed for Events, News and Blog, plus a sitemap containing all public HTML URLs. Clean builds remove output left from previews; the generic Eleventy plugin does not delete a site's output folder.

## Content types

The three editorial types have title, stable address and ID, publication date, timezone, author, tags, introduction, Markdown content, draft state and the same multi-image gallery. Publication date controls public eligibility independently of event scheduling.

- **Events** adds start, optional end, location or online venue, and registration URL.
- **Basic News** has no event dates or venue requirements. Records live in `src/news/` and join `collections.news`, with `/news/feed.xml`.
- **Products** keeps manufacturer and product-type registry keys, lifecycle status, short description, highlights and a Markdown long description. See the Products section below.
- **Blog** uses the Basic News core, with optional categories, author profile URL, biography and related posts. Records live in `src/blog/` and join `collections.blog`, with `/blog/feed.xml`.

The Products form shows its main fields, text and gallery together, with optional address and publication fields collapsed. Record search and filters run locally. Slugs are suggested from the title until edited. Uploads and image order support drag and drop as well as keyboard controls. Unsaved form data and uploads can be recovered after reload within the same local session. Saves remain explicit. Removed products can be restored from the archive without overwriting existing files.

Blog reading time is derived at build time from the Markdown prose, at an estimated 225 words per minute. It is not a second editable field. The example blog layout displays the estimate. Categories are a separate list from Eleventy's collection tags. Author links and biographies are optional; either requires an author name. Selecting **Show related posts** displays up to three public blog posts sharing tags or categories, ranked by shared topics and then recency. Drafts, future publication dates, noindex posts, and the current post are excluded. Shared membership in the `blog` collection alone does not count as a related topic.

Products lists are alphabetical. News and Blog lists are newest-first. Events lists use event start order. Each feed uses publication-date order. Content-type switching asks before discarding unsaved edits; record lists and image folders are scoped to the selected type.

## Products

Open Products from the landing grid, use `npm run products`, or run `content-tools products --site <folder>`. New records start as drafts and require at least one image with alt text. The included example registry is explicitly fictional; no real products or manufacturer data are copied from the original site.

Products retains the source wizard's `manufacturer`, `productType`, `status`, `shortDescription` and `highlights` fields. Highlights are one per line; commas stay within a highlight. Long descriptions live only in the Markdown body. Optional `website` values must use HTTP or HTTPS. IDs, existing permalinks and unknown metadata survive edits. Published slugs stay fixed.

Manufacturer and taxonomy options use stable keys with readable labels. By default, the site supplies `src/_data/manufacturers.json` as `{ "maker-key": { "name": "Manufacturer name" } }` and `src/_data/taxonomy.json` as `{ "productTypes": { "type-key": "Type label" }, "statuses": { "current": "Current", "discontinued": "Discontinued", "archived": "Archived" } }`. The form can add manufacturers without losing unsaved product edits. Edit product types and lifecycle labels in the site-owned JSON. Registry changes are read again on requests and saves.

Configure paths from the site root under `collections.products`, for example:

```json
{
  "folder": "products",
  "urlPrefix": "/products/",
  "layout": "layouts/products.njk",
  "manufacturers": "src/_data/manufacturers.json",
  "taxonomy": "src/_data/taxonomy.json",
  "archive": "content-archive/products",
  "legacyOriginals": "src/product-originals"
}
```

`folder`, `media` and other shared path options retain the conventions described above. Set `legacyOriginals` only when importing numbered originals from the source wizard. Reading never migrates files. Text-only edits keep the original image URLs without processing images. Changing the gallery copies those originals into the shared stable-ID storage, generates WebP copies and writes the shared `images`/`heroImage` metadata plus compatible `image`, `imageAlt`, `cardImage` and `gallery` fields. Legacy originals remain intact. Without configured originals, existing image and gallery fields remain intact during text edits.

Publication dates are optional for Products to support existing undated records. An omitted date leaves an otherwise eligible product public; a supplied future date schedules it. Draft, example, approval and noindex rules still apply. Lifecycle `archived` remains a public product status. **Archive product** is a separate removal action: after confirmation it moves the saved Markdown, managed originals and media into an archive outside the source folder. Configured legacy originals and matching legacy media are also retained there. It rejects stale records and uses the same lock, rollback and crash-recovery journal as saves. Use Removed products in the form or the CLI restore command to restore new archives. Older archives without a manifest require manual restoration.

Use `productData()` and `contentPlugin()` for a standalone Eleventy catalogue. `collections.products` and `collections.publicProducts` exclude private records in public builds; the example supplies site-owned list and detail templates. Products does not create an RSS feed. The shared sitemap includes public product URLs.

## Members

Members is for the organisations that belong to something: a logo, a name, a membership level, a short description for the card, and a page of its own with a long description and a gallery. Install it by name (`content-tools install --collections members`, or tick it in SCMS's Site Setup): like Products it is not part of a plain install. It adds `src/members/members.11tydata.js` (`memberData`), a landing page at `/members/` (`collectionKey: members`) and, when the site has none, a starter `src/_data/memberLevels.json` with one level.

A member has a name (the title), an address slug, a level, a website (optional), a short description, a long description (Markdown) and images. The first image added is the **logo** (the form's marked image, worded Logo in this tool); the others are the gallery. There is no date, author, tag or introduction, and a member is not in a feed. A member is public unless it is a draft.

**Levels** are a registry in the site, `src/_data/memberLevels.json` (or `collections.members.levels` in `content-tools.config.json`): `{ "key": { "label", "showLogo", "logoSize", "order" } }`. `order` is a number that sets the place of the level in the groups (the order of the file when it is left out); `showLogo: false` is a level whose cards have no logo (observers); `logoSize` is a name the site's styles use (`large` and `small` in the starter styles, as `member-card-large` and `member-card-small`). A member must have a level the registry has.

**Grouping and sorting.** `collections.members` is every member by name (capitals, accents and number length do not decide it). `collections.memberGroups` is the same members in groups, one for each level that has a member, in the order of the levels, each by name: `{ key, label, showLogo, logoSize, members }`; a member whose level is not in the registry is in a last group, "Other". `groupMembers()` and `sortMembers()` are exported from `11ty-content-tools/eleventy` for a site's own templates. The starter templates (`members-listing.njk`, `member-card.njk`, `member.njk`) draw a heading for each group, a card for each member and, for a member with a long description or a gallery, **Read more** to its own page.

**SVG logos.** The logo (and only the logo) may be an SVG, at most 256 KB. It is kept as the file it is: no smaller size is made, and it is shown only through an `<img>`, where a browser runs nothing in it. It is refused, with the reason, when it is not well-formed, has a DOCTYPE or entities, a script, `foreignObject`, an element that loads something (`image`, `iframe`, `animate` and the like), an event attribute (`onload`), a script address, an `@import`, or any `href` or `url(...)` that names something but a part of the drawing (`#name`). An SVG in the gallery is refused.

## Use on another site

Install this local package as a development dependency in that site:

```sh
npm install --save-dev /absolute/path/to/11ty-content-tools
npx --no-install content-tools --site .
```

The repository is marked private to prevent accidental npm publication. Local installs and `npm pack` work. Nothing needs to be published to use it locally.

Add a site-owned `content-tools.config.json`:

```json
{
  "schema": 1,
  "source": "src",
  "siteName": "Your site",
  "siteUrl": "https://your-site.invalid",
  "language": "en",
  "timezone": "Europe/Copenhagen",
  "previewUrl": "http://127.0.0.1:8080/",
  "collections": {
    "news": { "layout": "layouts/news.njk" },
    "blog": { "layout": "layouts/blog.njk" },
    "events": {
      "folder": "events",
      "urlPrefix": "/events/",
      "layout": "layouts/event.njk",
      "originals": "content-originals/events",
      "media": "assets/images/events",
      "mediaUrl": "/assets/images/events/",
      "maxImages": 16,
      "fields": [{ "key": "organiser", "label": "Organiser", "type": "text", "section": "details" }]
    }
  }
}
```

`source` and `originals` are paths from the site root. `folder` and `media` are paths within the source folder. Each collection has the same path and field options. `collections.news` configures Basic News. Defaults use `news`, `blog`, `events` or `products` in folder names and URL prefixes. The configuration is data, never executed JavaScript. No OCA-specific names, folders or registries are built into the utility.

Sites may change field labels and add fields of type `text`, `textarea`, `markdown`, `checkbox`, `datetime`, `tags`, `url`, `select` or `lines`. Sections are `details` and `text`. A `select` has an `options` array of strings. Each preset's required fields retain their type and validation. Unknown existing front-matter fields survive saves.

## Files and images

By default, the utility saves one record at `src/<events|news|blog|products>/<slug>.md`. The body is Markdown; front matter holds the shared fields and each preset's extra fields. For editorial records, `description` follows the introduction for existing page and feed integrations. Products uses `shortDescription` and keeps its long description only in the Markdown body. `contentType` is `event`, `basic-news`, `blog` or `product`. The matching collection tag is included automatically. Explicit content types keep a blog tagged `news` out of the Basic News record collection. The ID survives edits; published slugs stay fixed.

Images have their own stable IDs. Gallery order and the default image are independent. Originals are stored outside Eleventy's input, under `content-originals/<collection>/<record-key>/`. The utility writes 1600px and 640px WebP copies into `src/assets/images/<collection>/<record-key>/`. Only changed image bytes are resized; text and alt-text edits reuse existing derivatives. Commit the originals, Markdown and public image copies with the site. A fresh public build only needs passthrough copying of the public assets.

Uploads accept JPEG, PNG, WebP and GIF (the first frame becomes a static WebP), up to 10 MB and 40 megapixels per image. The combined JSON request limit is 64 MB. Alt text is required; captions and credits are optional. Images may be omitted entirely.

Writes are staged and commit failures roll back the image folders and Markdown together. A persisted journal also recovers a save interrupted by a process crash before the next server start or write. An event's content hash prevents overwriting an external edit. A site-local lock prevents concurrent utility writes. Preserve `.content-tools/` until an interrupted save has recovered. An unreadable journal or interrupted recovery itself is preserved for manual repair rather than guessed at.

## Native Eleventy integration

Use the example's directory data and layouts as the starting point for the site's own templates. In `src/events/events.11tydata.js`:

```js
import { eventData } from '11ty-content-tools/eleventy';
export default eventData({ layout: 'layouts/event.njk', urlPrefix: '/events/' });
```

For `src/news/news.11tydata.js`, import and export `newsData()`. For `src/blog/blog.11tydata.js`, use `blogData()`. For `src/products/products.11tydata.js`, use `productData()`. These helpers are exported from the same `11ty-content-tools/eleventy` entry point. They set the matching layout, collection membership and public URL prefix.

Create one site-owned plugin, for example `tools/editorial.mjs`:

```js
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentPlugin, loadConfigs } from '11ty-content-tools/eleventy';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const settings = await loadConfigs(root);
export default function editorial(config, site = {}) {
  contentPlugin(config, { settings, preview: Boolean(site.edit), sitemap: false });
}
```

The standalone Eleventy config registers `config.addPlugin(editorial)`. The engine config imports the same file and uses `scms({ plugins: [editorial] })`. The app's engine continues building the editing preview. The forms edit their collection files directly, independently of the engine's page editor, which currently lists `src/pages/**/index.md`. To register a subset, pass collection keys to `loadConfigs(root, ['news', 'blog'])`. Existing `loadConfig(root)` and `eventsPlugin(config, options)` calls remain supported for Events-only sites; `loadConfig(root, 'news')` or `'blog'` selects another preset.

The plugin supplies the native content collections and separate `publicEvents`, `publicNews` and `publicBlog` collections used for feeds, plus `products` and `publicProducts`. Products has no RSS feed. RSS uses the official Eleventy RSS plugin. Its entry IDs stay stable. A future event is public as soon as its publication date has arrived. Scheduling still requires a public build and deployment at the chosen time.

Drafts, examples and future publication dates are absent from public content pages. Preview mode includes them and should be paired with `noindex` in the site's layout, as the example shows. Preview feeds and sitemaps contain no item URLs. `noindex` content pages are excluded from public listings, RSS and sitemap discovery. Past events remain public until explicitly withdrawn.

## Sitemap integration

For a new site, `eventsPlugin(config, { settings, sitemap: true })` supplies `/sitemap.xml`. Enable this only when the site has no other template writing that URL.

For an existing sitemap, keep `sitemap: false` and use the shared helpers in the site's own template:

```js
import { publicEntries, sitemapXml } from '11ty-content-tools/eleventy';
export default class {
  data() { return { permalink: '/sitemap.xml', eleventyExcludeFromCollections: true }; }
  render({ collections, site }) {
    return sitemapXml(publicEntries(collections.all, {
      baseUrl: site.url,
      preview: !site.production
    }));
  }
}
```

This covers ordinary pages, products, news and events. It uses canonical absolute HTML URLs, deduplicates entries and excludes drafts, future publication dates, examples, noindex pages, external canonical URLs and non-HTML endpoints. `updated` or `lastModified` supplies `<lastmod>`; a build date is never invented. Saving identical content preserves its update date. Sitemaps exceeding protocol limits fail explicitly so the site can add an index.

A third way leaves the site's sitemap file alone: set `sitemap: 'merge'` in `contentPlugin`'s options (`content-tools install --add sitemap` does it in the plugin file it wrote). The build then puts the tools' part of the site's `sitemap.xml` right. It adds the News, Events, Blog, Products and Members pages the sitemap does not list, with the pages that list them (found by `collectionKey` or `contentType: listing`, and the Events archive), and takes out a page of the tools that is `noindex` or `sitemap: false`. The site's other lines stay as they are, and a sitemap that lists no addresses gets none. List pages are left out of collections on purpose, so `publicEntries` cannot see them; the plugin's own sitemap (`sitemap: true`) and the merge both list them.

## Checks

```sh
npm test
npm run test:browser
```

The main tests cover dates and DST, metadata preservation, stale edits, uploads, gallery identity, rollback, process-crash recovery, scoped paths, HTTP requests, public eligibility, RSS and sitemap coverage. Integration tests first build without any engine installed in the fixture, then build the same event with the sibling `11ty-scms-engine` and compare the page, RSS and sitemap byte for byte. That comparison runs when the sibling engine checkout and its installed packages are available; it is a development check, not a runtime dependency.

The browser check uses Playwright Chromium when available, or `CHROME_PATH` pointing to an installed Chromium executable. It checks form navigation, validation, uploads, saving, reopening and a 360px viewport. It reports a skip when no browser is installed.

## Boundaries and next slices

- `src/core/`: configuration, local HTTP, Markdown persistence, time handling and media work shared by later presets.
- `src/events.mjs`, `src/news.mjs`, `src/blog.mjs`, `src/products.mjs`: preset fields and normalization; Blog also supplies derived reading time and related-post helpers.
- `src/eleventy.mjs`: public-build integration, separate from authoring.
- `public/`: a schema-driven form and shared image UI.
- `examples/events/`: a standalone example; its layouts are site-owned.

Events, Basic News, Blog and Products are implemented. Further News presets remain available for later slices. Existing example records and galleries remain in place. The original OCA site has an adapter for this toolkit that retains its public catalogue frontend. Its legacy wizard remains available as a fallback. Desktop-app files are unaffected.

## Sample drafts on an existing site

Every tool provides **Create sample draft**, even in a populated collection. Creation goes through the shared writer, uses a collision-safe slug and fresh identity, and opens an existing tool-owned sample on repeat. The Samples filter includes tool-owned samples and older examples. Fixture flags are protected on saves, so clearing Draft alone cannot publish a sample. Use as new draft creates an independent, reviewable copy.

Agents can run `content-tools sample --site <folder> --collection news|events|blog|products [--dry-run] --json` or `content-tools draft-from-sample --site <folder> --collection <type> --slug <sample-slug> [--dry-run] --json`. The same functions are exported from `11ty-content-tools/samples` and the authoring API. Packaged sample definitions and two neutral sample images ship with the toolkit.

For Products, configure `samples.products.sourceSlug` to copy a valid existing product, or explicitly configure `samples.products.data` with registered manufacturer/type/status keys on an empty example site. Registries are never silently populated with invented values. All image copies have new ownership and IDs. Samples are created only on an explicit action, never on server startup.

Sites can opt into legacy date-only publication editing with collection `allowDateOnly: true`. Only existing date-only values can be retained; new values require a date and time. A collection's explicit `legacyReviewSlugs` allowlist can retain existing placeholder review pages as noindex while keeping them outside public discovery. OCA uses this for its 21 imported News records. This does not bypass draft or example exclusion and does not approve existing content.
