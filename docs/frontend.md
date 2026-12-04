# Public content templates

Every published record is an independent static Eleventy page. Visitors can open its URL directly. Listing pages, search and related links provide additional ways to reach it. None of the public templates require an authoring token, a login or a running content-tools server.

## Set a site up in one step

From the website root, with the package installed as a development dependency:

```sh
content-tools install --site . --site-url https://www.example.org --dry-run --json
content-tools install --site . --site-url https://www.example.org --json
```

The first line only reports. The result lists `created` files, `changed` files (each with what changed), `kept` files that were already there, and `notes` for what the command leaves to you. It writes `content-tools.config.json`, `tools/editorial/plugin.mjs`, a data file and a list page for each of News, Events and Blog (`--collections news,events` chooses, `--no-landing` skips the list pages, and a site that already has a page for a collection keeps it), and the templates `init-frontend` copies. It makes two edits: it imports the plugin in `eleventy.config.js` and adds it to a `const plugins = [...]` list, and it adds `.content-tools/` to `.gitignore`. An existing file is never replaced, and a second run changes nothing. A config of another shape is not edited: the notes say the two lines to add. Without `--site-url` the config gets `https://example.test` and a note says to set the real address, because the feeds need one.

## Feed links

The plugin makes a feed for each collection. To tell readers and browsers where they are, add this to the head of your page layout. The plain templates already have it.

```njk
{% for feed in contentTools.feeds %}<link rel="alternate" type="application/rss+xml" title="{{ feed.label | escape }}" href="{{ feed.path | escape }}">{% endfor %}
```

## Install reusable starting templates

From the website root:

```sh
content-tools init-frontend --site . --json
```

This copies templates into `src/_includes/content-tools/` and CSS and browser scripts into `src/assets/content-tools/`. Existing files are kept, so installing again cannot overwrite site customisations. Review updates to the package's `frontend/` directory and merge desired changes into your site-owned copies.

The templates cover Events, Basic News, Blog and Products. Shared components include cards, publication metadata, topic lists, main images, gallery images, captions, pagination, and empty states. Layouts use semantic HTML and documented `ct-` CSS classes; product enhancement also retains the original catalogue's `product-card` and `product-lightbox` classes.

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

`contentType: listing` prevents validation as an individual record. Excluding the listing from collections prevents a circular pagination dependency. Its pages still render as public HTML, but that explicit exclusion also omits them from the generic collection-based sitemap; add listing URLs in a site-owned sitemap if desired. All eligible detail pages remain in the supplied sitemap.

Events use `collections.events` in start-date order; News and Blog use their corresponding collections newest first. Pagination links work without JavaScript.

Products uses `content-tools/product-listing.njk` with `contentType: listing`, the site's listing permalink, and no pagination configuration. Its HTML contains cards linking to every eligible product. JavaScript progressively adds search, manufacturer/type/status filters, disabled options where no results are possible, result counts, clear filters and Back/Forward support. Filter state is held in URL parameters. If JavaScript or the catalogue fetch fails, the HTML cards remain usable. The default enhanced filter shows `current` products; `All statuses` includes historical products, which also retain direct detail URLs.

## Gallery and metadata behavior

The main image is chosen by `heroImage` ID. Gallery order is independent. Main images use larger WebP files; the remaining gallery uses smaller thumbnails linking to the larger files. Image links work without JavaScript; a dialog adds zoom when supported. Legacy `image`, `imageAlt` and `gallery` fields also render.

Blog displays author links, biography, categories, estimated reading time and related posts when supplied. Event pages show event dates and venue independently of publication date. All plain metadata is escaped; the Markdown body is rendered HTML and assumes trusted editorial authors.

Drafts, examples and future publication dates stay out of public pages. Noindex records can have detail pages but stay out of public listings, feeds and sitemap. Preview mode includes private records, marks its pages noindex and empties public feeds and sitemap. Clean preview output before building public output; noindex is not access control.

## Style the HTML

The base layout loads `/assets/content-tools/content.css`. Edit the copied stylesheet in your website to match its design. Shared selectors include:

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
