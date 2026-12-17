# Public content templates

Every published record is an independent static Eleventy page. Visitors can open its URL directly. Listing pages, search and related links provide additional ways to reach it. None of the public templates require an authoring token, a login or a running content-tools server.

## Set a site up in one step

From the website root, with the package installed as a development dependency:

```sh
content-tools install --site . --site-url https://www.example.org --dry-run --json
content-tools install --site . --site-url https://www.example.org --json
```

The first line only reports. The result lists `created` files, `changed` files (each with what changed), `kept` files that were already there, and `notes` for what the command leaves to you. It writes `content-tools.config.json`, `tools/editorial/plugin.mjs`, a data file and a list page for each of News, Events, Blog, Products and Members (`--collections news,events` chooses, `--no-landing` skips the list pages, and a site that already has a page for a collection keeps it; Products and Members also get the choices their forms need), and the page file that holds your layout. The templates and styles are served by the package (see below). It makes two edits: it imports the plugin in `eleventy.config.js` and adds it to a `const plugins = [...]` list, and it adds `.content-tools/` to `.gitignore`. An existing file is never replaced, and a second run changes nothing. The data files are written last, after both edits: a tool's data file is the site's record that it is set up (and a clone of the site carries it), so a run that stops part way leaves none, and running it again finishes the job. A config of another shape is not edited: the notes say the two lines to add. Without `--site-url` the config gets `https://example.test` and a note says to set the real address, because the feeds need one.

### Follow-ups the command can do for you

Two things a site may want are not part of a plain install, because they change a file the site already has. The result lists them in `offers` (each has an `id`, a `button` label, the `path` it would change and a plain `text`), and `--add` does them:

```sh
content-tools install --site . --add feed-links,sitemap --json
```

- `feed-links` puts the line from Feed links (below) on its own line just before `</head>` in your page layout. A layout with no head, or more than one, is left alone and a note says so.
- `sitemap` is for a site that makes its own `sitemap.xml`. It does not edit that file. It sets `sitemap: 'merge'` in `tools/editorial/plugin.mjs`, and the build then puts the pages of the tools right in what the site's sitemap builds: the News, Events, Blog, Products and Members pages that the site's sitemap does not list are added, together with the pages that list them (the News page, the Events page and its archive, and so on); a page of the tools that is marked `noindex` or `sitemap: false` is taken out if the site's sitemap lists it. Every other line of the site's stays as it is, a page it lists is not added twice, and a sitemap with no addresses in it (a staging build) gets none. Drafts, pages not yet published and placeholders are never added, and neither are pages of the site's own that its sitemap chose not to list.

Both are one small change you can undo, and a second run changes nothing. The advice text stays in the result for anything that does not know `offers`.

## Where the pages sit, and how to restyle them

The tools' pages are drawn inside **your** page layout, so they get your header, footer and fonts with nothing copied. `content-tools install` looks for the layout that prints `{{ content }}` (`src/_includes/layouts/base.njk` first) and writes its name into one file, `src/_includes/content-tools/page.njk`:

```njk
---
layout: layouts/base.njk
---
<link rel="stylesheet" href="/assets/content-tools/content.css">
<div class="ct-root">{{ content | safe }}</div>
<script src="/assets/content-tools/product-zoom.js" defer></script>
```

That is the container: whatever your layout prints at `{{ content }}` is where the tools land. To use another layout, change that one line. With no layout found, the package's plain page is used and the install says so. The styles and scripts are served from `/assets/content-tools/`; the package adds them to the build itself.

The default stylesheet is neutral and takes its look from the site. It uses your `--accent`, `--text` (or `--ink`), `--muted`, `--line`, `--wash` and `--radius` when your CSS defines them. To restyle the tools only, set any of these, for example in your own CSS:

| Variable | Used for |
| --- | --- |
| `--ct-accent` | links, buttons, Read more, current tab |
| `--ct-ink`, `--ct-muted` | text, dates and captions |
| `--ct-line`, `--ct-wash`, `--ct-surface` | borders, card background, page background |
| `--ct-radius`, `--ct-gap` | corners, space between cards |

The defaults leave your headings and links alone, so they keep the site's own type and colours. Cards, tabs and buttons are styled by class, which a site's broad rules (`a`, `h3`) cannot break. To change one, use a variable, or a selector with one more class or element than the default, such as `main .ct-card-title`. All rules sit under `.ct-root`.

## The list and the page

Every tool has the same two views. The list shows a card (image, a small line with the date, level or manufacturer, a title, the short text and **Read more**). The page has the full text, the details and the gallery, and a link back to the list. Card classes: `ct-card`, `ct-card-media`, `ct-card-body`, `ct-eyebrow`, `ct-card-title`, `ct-more`. Products and Members keep `product-card` and `member-card` as well.

**Events** have two pages: `/events/` lists the upcoming events (soonest first) and `/events/archive/` the past ones (latest first). An event is past once its end has passed; with no end it stays upcoming for a day after it starts. A static site shows the split of its last build, so rebuild it daily. The archive page is made by the package at the Events page's address plus `archive/`, so it moves with the Events page and needs no file. A site that wants its own can add a page with `eventsView: archive` in its front matter and the package makes none.

**Members** are grouped by level, and each level sets the card in `src/_data/memberLevels.json`: `showLogo: false` for no logo (observers), `logoSize: "large"` or `"small"`, and `order`. A new install starts with Sustaining and Level A (large), Level B and C (small) and Observer (no logo); edit the labels and the order to suit. A member with a long description or a gallery gets a page, and its card **Read more**.

## Feed links

The plugin makes a feed for each collection. To tell readers and browsers where they are, add this to the head of your page layout (`content-tools install --add feed-links` does it for you). The plain templates already have it.

```njk
{% for feed in contentTools.feeds %}<link rel="alternate" type="application/rss+xml" title="{{ feed.label | escape }}" href="{{ feed.path | escape }}">{% endfor %}
```

## Templates and styles come with the package

A site does not need its own copy of the templates or the stylesheet. The package serves them to the build, and a site that wants to change one copies just that file. The one file `content-tools install` writes is `src/_includes/content-tools/page.njk`, because it holds the site's layout.

This keeps sites current: when the package improves a template, every site that has not copied it gets the improvement on its next build.

### Change a template or the styles: `eject`

```sh
content-tools eject events --site .          # the event page and the events list
content-tools eject card css --site .        # the card, and content.css
content-tools eject --all --site .           # everything (init-frontend does the same)
content-tools eject cards --dry-run --site . # say what would be copied
```

A name is a tool (`events`, `news`, `blog`, `products`, `members`), a group (`cards`, `parts`, `css`, `scripts`) or a file (`card`, `hero.njk`, `content.css`). The files go to `src/_includes/content-tools/` and `src/assets/content-tools/`. A file the site has is used instead of the package's, and an existing file is never replaced. A change to the colours or spacing seldom needs a copy: set the `--ct-*` variables, or write your own CSS after it.

Restart a running `eleventy --serve` after copying a file, so it notices.

### Take the package's improvements into the copies: `update`

```sh
content-tools update --site .                       # report only
content-tools update --apply --site .               # update the copies you did not change
content-tools update --apply --write-new --site .   # also save the package's file beside the ones you changed (file.package)
content-tools update --apply --force --site .       # replace the ones you changed too, keeping yours as file.orig
```

`eject` records which version of each file it copied (in `src/_includes/content-tools/.package-copies.json`, which is committed with the site). `update` compares that with the copy and the package's file:

| Result | Meaning | What `--apply` does |
| --- | --- | --- |
| `current` | The copy is the package's file. | Nothing. |
| `available` / `updated` | You did not change the copy, and the package has a newer file. | Replaces the copy. |
| `yours` | You changed the copy, and the package's file is as it was. | Nothing. |
| `conflicts` | You changed the copy and the package did too, or there is no record of where the copy came from. | Nothing, unless `--write-new` or `--force`. |

`page.njk` is the site's own and is never updated. Files that were never copied are served by the package and are always current.

### Move a site that has its own templates onto the defaults

Tested on a copy of the OCA site (its own header, hero with breadcrumbs, fonts and colours, and its own member templates). What it took:

1. `content-tools install --collections news,events,blog,members` (it detected `layouts/base.njk`, wrote `page.njk`, and registered the package templates in the existing `tools/editorial/plugin.mjs`).
2. Point each tool's data file and landing page at `content-tools/…` layouts instead of the site's own, then delete the site's old copies of those layouts.
3. `content-tools eject heading`, then put the site's hero and breadcrumbs in `heading.njk`. Every list and page draws its title through this one small file.
4. Delete the site's old CSS rules for the same class names (`.member-card`, `.member-logo`). They are the site's own and win over the defaults.

The site's colours, radius and fonts needed no CSS. Products kept the site's own catalogue and templates.

## Copy every template at once

`content-tools init-frontend --site . --json` copies all of them, as `eject --all` does. Sites installed before templates were served by the package already have copies; `update` works for them too, but reports a changed file as a conflict, because there is no record of its version.

## Register build helpers

Load the selected collection settings once and register both plugins:

```js
import { contentPlugin, loadConfigs } from '11ty-content-tools/eleventy';
import { frontendPlugin } from '11ty-content-tools/frontend';
const settings = await loadConfigs(process.cwd());
export default function(config) {
  config.addPlugin(contentPlugin, {
    settings,
    preview: process.env.CONTENT_TOOLS_PREVIEW === '1',
    sitemap: true
  });
  config.addPlugin(frontendPlugin, { settings });
  config.addPassthroughCopy({ 'src/assets': 'assets' });
  return {
    dir: { input: 'src', output: 'dist' },
    templateFormats: ['md', 'njk', '11ty.js'],
    markdownTemplateEngine: false
  };
}
```

Use `loadConfigs(root, ['events', 'blog'])` for a subset. Disable the supplied sitemap if your site already writes `/sitemap.xml`. The frontend plugin adds the product catalogue JSON at the configured Products prefix. Do not register it if the site already supplies that endpoint; the OCA integration retains its original endpoint and templates.

In each collection's directory data, select the appropriate layout. For Events:

```js
import { eventData } from '11ty-content-tools/eleventy';
export default eventData({ layout: 'content-tools/event.njk', urlPrefix: '/events/' });
```

Use `newsData` with `content-tools/news.njk`, `blogData` with `content-tools/blog.njk`, or `productData` with `content-tools/products.njk`. Match the layout and URL prefix in the site's collection configuration. Existing site-owned layouts can include the components individually instead of adopting these entire layouts.

## Create listing pages

The toolkit example contains ready-to-adapt listing files under `examples/events/src/`. Events, News and Blog use native Eleventy pagination. For example, `src/blog/index.njk`:

```njk
---
layout: content-tools/listing.njk
title: Blog
contentType: listing
collectionKey: blog
eleventyExcludeFromCollections: true
pagination:
  data: collections.blog
  size: 12
  alias: entries
permalink: /blog/{% if pagination.pageNumber > 0 %}page/{{ pagination.pageNumber + 1 }}/{% endif %}
---
```

`contentType: listing` prevents validation as an individual record. Excluding the listing from collections prevents a circular pagination dependency. Its pages still render as public HTML, but that exclusion also hides them from any sitemap that reads the collections. So the plugin's sitemap (`sitemap: true` or `sitemap: 'merge'`) finds the list pages itself: a page whose front matter has `collectionKey: <tool>` or `contentType: listing`, at its permalink up to the first template tag (the first page of a paginated list), and the Events archive the package makes. A list page that is `noindex`, `sitemap: false`, a draft or a placeholder is not listed. A sitemap you write yourself with `publicEntries` does not see list pages; use `sitemap: 'merge'` for that. All eligible detail pages are in the supplied sitemap.

Events use `collections.events` in start-date order; News and Blog use their corresponding collections newest first. Pagination links work without JavaScript.

Products uses `content-tools/product-listing.njk` with `contentType: listing`, the site's listing permalink, and no pagination configuration. Its HTML contains cards linking to every eligible product. JavaScript progressively adds search, manufacturer/type/status filters, disabled options where no results are possible, result counts, clear filters and Back/Forward support. Filter state is held in URL parameters. If JavaScript or the catalogue fetch fails, the HTML cards remain usable. The default enhanced filter shows `current` products; `All statuses` includes historical products, which also retain direct detail URLs.

## Gallery and metadata behavior

The main image is chosen by `heroImage` ID. Gallery order is independent. Main images use larger WebP files; the remaining gallery uses smaller thumbnails linking to the larger files. Image links work without JavaScript; a dialog adds zoom when supported. Legacy `image`, `imageAlt` and `gallery` fields also render.

Blog displays author links, biography, categories, estimated reading time and related posts when supplied. Event pages show event dates and venue independently of publication date. All plain metadata is escaped; the Markdown body is rendered HTML and assumes trusted editorial authors.

Drafts, examples and future publication dates stay out of public pages. Noindex records can have detail pages but stay out of public listings, feeds and sitemap. Preview mode includes private records, marks its pages noindex and empties public feeds and sitemap. Clean preview output before building public output; noindex is not access control.

## Style the HTML

The base layout loads `/assets/content-tools/content.css`. To change it, set the `--ct-*` variables or write your own CSS, or copy the stylesheet with `content-tools eject css` and edit the copy. Shared selectors include:

| Selector | Purpose |
| --- | --- |
| `.ct-shell`, `.ct-entry` | Overall page and article widths |
| `.ct-event`, `.ct-news`, `.ct-blog`, `.ct-product` | Type-specific detail styling |
| `.ct-intro`, `.ct-meta`, `.ct-details` | Introduction, publication metadata and event/specification details |
| `.ct-prose` | Markdown headings, paragraphs, lists, quotations, code and tables |
| `.ct-hero`, `.ct-gallery` | Main image and remaining gallery |
| `.ct-cards`, `.ct-card`, `.product-card` | Responsive listing cards |
| `.ct-pagination`, `.ct-nav` | Page navigation and section links |
| `.product-lightbox` | Optional image zoom dialog |

Brand colours are CSS custom properties such as `--ct-ink`, `--ct-muted`, `--ct-accent` and `--ct-line`. The stylesheet preserves natural article image proportions, constrains long content, and provides visible keyboard focus. The forms' `public/styles.css` is separate and does not affect the website.

The [Events and Blog guide](events-and-blog.md) explains the stored data and provides additional template/CSS examples. The installed templates are the reusable implementation; that guide's snippets remain optional site-owned alternatives.

## OCA compatibility

The original OCA site retains its detail layout, directory, cards, search scripts, image zoom, registry-derived filters, and `/oca-aes70-products/` addresses. Its catalogue plugin uses shared publication validation without registering a second `products` collection. Existing undated products remain valid.

The image build supports both numbered legacy originals and shared stable-ID galleries. Text-only edits preserve legacy image URLs and skip conversion. Changing legacy gallery order, alt text, selection or uploaded images converts that record into a managed gallery; old originals remain intact. Managed derivatives are generated during the save and are not overwritten by the legacy image builder. Unchanged legacy derivatives are reused instead of rebuilding the entire catalogue.

## Date format

Dates on the pages are shown as `4 December 2026` (with the time, `4 December 2026 at 14:30`, where there is one). To show them as `2026-12-04` (with `2026-12-04 14:30`), set `dateFormat` to `iso` in `content-tools.config.json`:

```json
{ "schema": 1, "dateFormat": "iso" }
```

`long` is the default. It applies to every page the templates and the `contentToolsDate` filter draw; the dates stored in the files are not changed.

## Showing the title and the introduction on a page

The package's entry and list pages print the title (an `<h1>`) and, on an entry's own page, its introduction. Both can be left out.

- **One entry:** the form's *Title on the page* and *Introduction on the page* choices (Site default, Show, Hide) write `titleOnPage` and `introOnPage` (`show` or `hide`) into the entry. Empty is not written, so the entry follows the site default. The card on a list always shows its introduction.
- **A whole collection:** give the collection's data file the defaults, for example `newsData({ layout: 'content-tools/news.njk', showTitle: false, showIntro: false })`. An entry's own choice wins over it.
- **A list page:** add `titleOnPage: hide` to its front matter. Anything written in the list page's own body is printed after the heading, so a site can write its own.
