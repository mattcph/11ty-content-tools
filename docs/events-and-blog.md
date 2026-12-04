# Events and Blog site guide

Events and Blog save ordinary Markdown and image files in your website repository. Eleventy reads those files at build time, combines them with your Nunjucks layouts, and writes static HTML. Your site's CSS styles that HTML. The authoring forms and their stylesheet are separate from the public website.

This guide covers the current data contract and provides layouts and CSS you can adapt. All paths below are relative to the website root. The toolkit's own example site lives in `examples/events/` and already has simpler layouts; the examples here are optional replacements for a site you are styling.

## Where content is stored

The reusable implementation is described in [Public content templates](frontend.md). The layout and CSS snippets below remain independent alternatives you can adapt.

With the default configuration, the relevant files are:

```text
content-tools.config.json
content-originals/
  events/<record-key>/<image-id>.png
  blog/<record-key>/<image-id>.jpg
src/
  events/<slug>.md
  events/events.11tydata.js
  blog/<slug>.md
  blog/blog.11tydata.js
  _includes/layouts/
  assets/images/events/<record-key>/<image-id>.webp
  assets/images/events/<record-key>/<image-id>-card.webp
  assets/images/blog/<record-key>/...
  assets/css/content.css
```

Each record is one Markdown file. The YAML between the opening `---` lines contains structured metadata; everything after the closing `---` is the main Markdown body. The form's Content field becomes this body, rather than a front-matter `body` property.

The record key used for images is the first 24 hexadecimal characters of the SHA-256 hash of the record's stable `id`. It is independent of the slug. Images also have stable IDs, so changing a draft's address or rearranging its images does not change their identities.

Commit the Markdown, original uploads, generated WebP files, configuration, templates and CSS with the site. Public builds use the saved WebP files and do not need to regenerate images. Generated site output, such as `dist/`, is rebuildable. `.content-tools/` holds local locking and recovery state; preserve it if a save was interrupted until recovery finishes.

### Event record

An illustrative file at `src/events/template-workshop.md`:

```yaml
---
id: illustrative-event-id
slug: template-workshop
contentType: event
title: Template workshop
draft: true
date: '2026-12-01T10:00:00+01:00'
timezone: Europe/Copenhagen
author: Editorial team
tags:
  - events
  - templates
starts: '2027-02-01T10:00:00+01:00'
ends: '2027-02-01T11:00:00+01:00'
location: Online
registrationUrl: https://registration.example.test/workshop/
introduction: A fictional workshop for reviewing an event template.
description: A fictional workshop for reviewing an event template.
images: []
heroImage: ''
updated: '2026-12-04T09:00:00.000Z'
---

## What we will cover

This is the **main description**, written in Markdown.
```

These are illustrative values, not an actual event. The wizard generates IDs and update dates. It includes the collection tag automatically and copies `introduction` into `description` for existing description integrations.

### Shared fields and event fields

| Field | Storage and meaning |
| --- | --- |
| `title`, `slug` | Required strings. A slug uses lowercase letters, numbers and single hyphens. |
| `id` | Generated on first save and retained on edits. Do not change it to rename a record. |
| `contentType` | `event` or `blog`. Distinguishes records even when their topic tags overlap. |
| `draft` | Boolean. New records start as drafts. Saving does not deploy the site. |
| `date` | Required publication timestamp. Controls when public builds may include the record. |
| `timezone` | Required IANA timezone, such as `Europe/Copenhagen`. Used for form entry and display. |
| `author` | Optional name or organisation. |
| `tags` | Array of strings after saving. Includes `events` or `blog` plus editorial topic tags. |
| `introduction`, `description` | Required introduction and its compatibility copy. Templates should display one of them. |
| Markdown body | Required main content. Keep the page title in the template and begin body headings at `##`. |
| `starts`, `ends` | Events only. Start is required; end is optional and cannot precede start. |
| `location`, `registrationUrl` | Events only. Venue or online location is required; registration URL is optional HTTP(S). |
| `updated` | Written when a save changes content; unchanged saves keep the previous value. |
| `images`, `heroImage` | Gallery metadata and the selected default image ID. Both types can have no images. |
| `image`, `imageAlt` | Compatibility fields derived from the default image. Legacy single-image fields survive text edits. |
| `permalink` | Optional existing override of the computed public URL. Preserved by saves. |

Dates are stored with explicit UTC offsets. The form converts local entry using the selected timezone and asks which offset to use when a daylight-saving transition repeats a local time. Publication `date` and event `starts` have different jobs: an event next February can be public now. A scheduled publication still needs a site build and deployment after that time.

Unknown existing front-matter fields survive saves. Sites can add form fields through their collection configuration. Adding a field does not automatically add it to the page: the layout must render it.

### Blog fields

Blog uses the shared fields without `starts`, `ends`, `location` or `registrationUrl`. Its files live in `src/blog/`, have `contentType: blog`, and include the `blog` collection tag. Blog adds:

| Field | Meaning |
| --- | --- |
| `categories` | Optional string array, separate from topic tags. |
| `authorProfile` | Optional HTTP(S) URL. Requires an author name. |
| `authorBio` | Optional biography text. Requires an author name. |
| `relatedPosts` | Optional boolean enabling related-post presentation in a supporting layout. |
| `readingMinutes` | Derived by the plugin during the build, at 225 prose words per minute, with a minimum of one minute. It is not an editable stored field. |

For example, the Blog-specific part of front matter can be:

```yaml
contentType: blog
tags: [blog, templates]
categories: [Design]
author: Editorial team
authorProfile: https://authors.example.test/editorial/
authorBio: A fictional byline for template review.
relatedPosts: true
```

Related posts are chosen at build time by shared tags or categories, then recency. The `blog` collection tag alone is not a shared topic. The helper excludes the current post, drafts, examples, future publications and noindex records, and returns up to three posts by default.

### Gallery data

`images` is an ordered array. Each entry stores `id`, original upload `name`, `src` for the larger WebP, `card` for the smaller WebP, `alt`, optional `caption` and `credit`, plus `original`, `hash`, `width` and `height`. The last four describe the original file path, byte hash and rendered larger-image dimensions.

Originals stay outside Eleventy's input. The WebP sizes fit within 1600 × 1600 and 640 × 640 pixels, without enlargement. The wizard reuses derivatives when image bytes have not changed. Uploads accept JPEG, PNG, WebP and GIF, up to 10 MB and 40 megapixels per file; GIF becomes a static image. The default gallery limit is 16 images and can be configured.

`heroImage` references an image ID, not its position in the array. To render the main image, find the matching ID. To render the remaining gallery, use the other entries in array order. Keep the managed paths and IDs intact when editing Markdown manually; the wizard needs them to find originals on later saves.

## Make the data available to Eleventy

Install the toolkit as described in the [README](../README.md#use-on-another-site). These examples use ES modules, so the website's `package.json` needs `"type": "module"` for the `.js` directory data files.

### Site configuration

At the website root, `content-tools.config.json` can contain:

```json
{
  "schema": 1,
  "source": "src",
  "siteName": "Your site",
  "siteUrl": "https://your-site.example.test",
  "language": "en",
  "timezone": "Europe/Copenhagen",
  "collections": {
    "events": { "layout": "layouts/event.njk", "urlPrefix": "/events/" },
    "blog": { "layout": "layouts/blog.njk", "urlPrefix": "/blog/" }
  }
}
```

Use the site's actual public URL. Collection `folder` and `media` settings are relative to `source`; `originals` is relative to the website root. `mediaUrl` is the public URL prefix for the image files. If you change a content URL prefix or layout here, pass the same values to the directory data helper below. The helper does not read this JSON automatically.

### Eleventy configuration

For a standalone site, `eleventy.config.mjs`:

```js
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentPlugin, loadConfigs } from '11ty-content-tools/eleventy';

const root = dirname(fileURLToPath(import.meta.url));
const settings = await loadConfigs(root, ['events', 'blog']);

export default function(config) {
  config.addPlugin(contentPlugin, {
    settings,
    preview: process.env.CONTENT_TOOLS_PREVIEW === '1',
    sitemap: true
  });
  config.addPassthroughCopy({ 'src/assets': 'assets' });
  return {
    dir: { input: 'src', output: 'dist' },
    templateFormats: ['md', 'njk', '11ty.js'],
    markdownTemplateEngine: false,
    htmlTemplateEngine: 'njk'
  };
}
```

Run Eleventy from the website root. If the site already has a configuration, merge the plugin and asset copy into it. Enable `sitemap: true` only if nothing else writes `/sitemap.xml`. The [README sitemap integration](../README.md#sitemap-integration) covers an existing sitemap. In an engine-based site, register the same content plugin through the engine's site-owned plugin mechanism; keep its preview flag consistent with the engine's editing mode.

### Events directory data

`src/events/events.11tydata.js`:

```js
import { eventData } from '11ty-content-tools/eleventy';
export default eventData({ layout: 'layouts/event.njk', urlPrefix: '/events/' });
```

### Blog directory data

`src/blog/blog.11tydata.js`:

```js
import { blogData } from '11ty-content-tools/eleventy';
export default blogData({ layout: 'layouts/blog.njk', urlPrefix: '/blog/' });
```

Directory data supplies the layout, collection membership, content type and computed permalink. A saved `slug` produces `/events/<slug>/` or `/blog/<slug>/`; without one, the helper uses the file slug. An explicit permalink takes precedence. Published records retain their slug when edited in the wizard.

### Template data and collections

On a detail page, front-matter values are directly available as `title`, `starts`, `images`, and so on. `content` is the body rendered from Markdown into HTML. `page.url` is the resulting URL; `page.date` is Eleventy's date object. The plugin also supplies `readingMinutes` on Blog pages and the `contentToolsPreview` flag.

On a list page, each collection entry has `item.data.title`, `item.data.images`, and the other metadata under `item.data`. Use `item.url` for links rather than reconstructing URLs from slugs, so existing permalinks keep working.

| Collection | Order and contents |
| --- | --- |
| `collections.events` | Event start ascending. Public, discoverable events in public mode; includes private records in preview. |
| `collections.blog` | Publication date descending. Public, discoverable posts in public mode; includes private records in preview. |
| `collections.publicEvents`, `collections.publicBlog` | Publication date ascending for feeds. Empty in preview. |

Public mode excludes drafts, `published: false`, `example: true`, `contentStatus` values `example`, `placeholder` or `draft`, and future publication dates. `noindex: true` or `robots` containing `noindex` excludes discovery through lists, RSS and sitemap, but the detail page can still be generated. Print the robots directive in the page head too, as the base layout below does. Past events remain public.

The plugin creates `/events/feed.xml` and `/blog/feed.xml`, with newest items first, unless feeds are disabled. Sitemap output is optional. `contentTools` contains site URL, site name, language and enabled feed links. The `contentToolsDate(value, timezone)` filter displays a date and time in the chosen zone; `contentToolsAbsolute` resolves URLs against the site URL.

## Render pages with site-owned templates

These examples introduce `ct-` CSS classes for the website. They are styling hooks you own, not classes that the forms or plugin add automatically. Keep the markup and stylesheet together when adapting them.

### Base layout

`src/_includes/layouts/base.njk` loads the public stylesheet and wraps the rendered page:

```njk
<!doctype html>
<html lang="{{ contentTools.language | escape }}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{{ title | escape }}</title>
  <meta name="description" content="{{ (introduction or description or '') | escape }}">
  <link rel="stylesheet" href="/assets/css/content.css">
  {% if contentToolsPreview %}
    <meta name="robots" content="noindex, nofollow">
  {% elif noindex %}
    <meta name="robots" content="noindex">
  {% elif robots %}
    <meta name="robots" content="{{ robots | escape }}">
  {% endif %}
  {% for feed in contentTools.feeds %}
    <link rel="alternate" type="application/rss+xml"
      href="{{ feed.path | escape }}" title="{{ feed.label | escape }}">
  {% endfor %}
</head>
<body class="ct-site">
  <main class="ct-shell">{{ content | safe }}</main>
</body>
</html>
```

### Gallery component

`src/_includes/components/gallery.njk` renders the selected main image and the remaining gallery. The larger main image is not lazy-loaded; secondary images are. It also handles a legacy single image.

```njk
{% for picture in images %}
  {% if picture.id == heroImage %}
    <figure class="ct-hero">
      <img src="{{ picture.src | escape }}" alt="{{ picture.alt | escape }}"
        width="{{ picture.width }}" height="{{ picture.height }}">
      {% if picture.caption or picture.credit %}
        <figcaption>{{ picture.caption | escape }}{% if picture.credit %} · {{ picture.credit | escape }}{% endif %}</figcaption>
      {% endif %}
    </figure>
  {% endif %}
{% endfor %}
{% if image and not images.length %}
  <figure class="ct-hero"><img src="{{ image | escape }}" alt="{{ imageAlt | escape }}"></figure>
{% endif %}
<div class="ct-gallery">
  {% for picture in images %}
    {% if picture.id != heroImage %}
      <figure>
        <a href="{{ picture.src | escape }}">
          <img src="{{ picture.card | escape }}" alt="{{ picture.alt | escape }}" loading="lazy">
        </a>
        {% if picture.caption or picture.credit %}
          <figcaption>{{ picture.caption | escape }}{% if picture.credit %} · {{ picture.credit | escape }}{% endif %}</figcaption>
        {% endif %}
      </figure>
    {% endif %}
  {% endfor %}
</div>
```

This component puts all pictures together. To put the additional gallery after the body, split its two sections into separate includes, as the toolkit example does.

### Event layout

`src/_includes/layouts/event.njk`:

```njk
---
layout: layouts/base.njk
---
<article class="ct-entry ct-event">
  <header>
    {% if draft %}<p class="ct-notice">Draft preview</p>{% endif %}
    <h1>{{ title | escape }}</h1>
    <p class="ct-intro">{{ (introduction or description) | escape }}</p>
  </header>
  <dl class="ct-details">
    <dt>Starts</dt><dd><time datetime="{{ starts | escape }}">{{ starts | contentToolsDate(timezone) }}</time></dd>
    {% if ends %}<dt>Ends</dt><dd><time datetime="{{ ends | escape }}">{{ ends | contentToolsDate(timezone) }}</time></dd>{% endif %}
    <dt>Timezone</dt><dd>{{ timezone | escape }}</dd>
    <dt>Location</dt><dd>{{ location | escape }}</dd>
  </dl>
  {% if registrationUrl %}<p><a class="ct-button" href="{{ registrationUrl | escape }}">Register for this event</a></p>{% endif %}
  {% include 'components/gallery.njk' %}
  <div class="ct-prose">{{ content | safe }}</div>
</article>
```

### Blog layout

`src/_includes/layouts/blog.njk`:

```njk
---
layout: layouts/base.njk
---
<article class="ct-entry ct-blog">
  <header>
    {% if draft %}<p class="ct-notice">Draft preview</p>{% endif %}
    <h1>{{ title | escape }}</h1>
    <p class="ct-meta">
      <time datetime="{{ page.date.toISOString() }}">{{ page.date | contentToolsDate(timezone) }}</time>
      {% if author %} · {% if authorProfile %}<a href="{{ authorProfile | escape }}" rel="author">{{ author | escape }}</a>{% else %}{{ author | escape }}{% endif %}{% endif %}
      · {{ readingMinutes }} min read (estimated)
    </p>
    {% if categories.length %}<p class="ct-meta">Categories: {{ categories | join(', ') | escape }}</p>{% endif %}
    <p class="ct-intro">{{ (introduction or description) | escape }}</p>
  </header>
  {% include 'components/gallery.njk' %}
  <div class="ct-prose">{{ content | safe }}</div>
  {% if authorBio %}<section class="ct-author"><h2>About {{ author | escape }}</h2><p>{{ authorBio | escape }}</p></section>{% endif %}
</article>
{% if relatedPosts %}
  {% set related = collections.blog | contentToolsRelatedPosts(page.url, tags, categories) %}
  {% if related.length %}
    <aside class="ct-related"><h2>Related posts</h2><ul>
      {% for post in related %}<li><a href="{{ post.url | escape }}">{{ post.data.title | escape }}</a></li>{% endfor %}
    </ul></aside>
  {% endif %}
{% endif %}
```

Escape plain metadata when rendering it. Use `safe` for Eleventy's rendered `content` so paragraph and heading tags become HTML. That does not sanitize author HTML; this setup assumes trusted editorial Markdown. The example configuration disables Nunjucks execution inside Markdown bodies.

### Event listing

For `src/events/index.njk`, explicitly use `contentType: listing` so the directory's event data does not make the list itself an event requiring a start date and venue.

```njk
---
layout: layouts/base.njk
title: Events
contentType: listing
permalink: /events/
---
<h1>Events</h1>
<ul class="ct-cards">
  {% for item in collections.events %}
    <li class="ct-card">
      <h2><a href="{{ item.url | escape }}">{{ item.data.title | escape }}</a></h2>
      <p class="ct-meta">{{ item.data.starts | contentToolsDate(item.data.timezone) }}</p>
      <p>{{ (item.data.introduction or item.data.description) | escape }}</p>
      {% if item.data.draft %}<p class="ct-notice">Draft preview</p>{% endif %}
    </li>
  {% else %}<li>No events to show.</li>{% endfor %}
</ul>
```

For a Blog list at `src/blog/index.njk`, use the same structure with `title: Blog`, `permalink: /blog/`, `contentType: listing`, and `collections.blog`. Replace the start-time paragraph with `item.date | contentToolsDate(item.data.timezone)` and optionally `item.data.readingMinutes`. Lists can live on other pages too; collections are available throughout the build.

## Style the resulting HTML

Create `src/assets/css/content.css`. The asset copy in the Eleventy configuration makes it available at `/assets/css/content.css`, which the base layout loads. CSS changes belong in the site source; editing generated `dist/` files will be overwritten by the next build.

The selectors below match the templates above. `.ct-event` and `.ct-blog` let you vary the two page types; `.ct-prose` styles the ordinary `h2`, `p`, `ul`, `blockquote`, code and images that Markdown produces. If you keep the existing example layouts instead, add the matching classes or adapt these selectors to their markup.

### Public stylesheet

```css
.ct-site {
  --ct-ink: #203040;
  --ct-muted: #526170;
  --ct-accent: #075e77;
  --ct-line: #cbd5df;
  margin: 0;
  color: var(--ct-ink);
  background: #fff;
  font: 1rem/1.65 system-ui, sans-serif;
}
.ct-site *, .ct-site *::before, .ct-site *::after { box-sizing: border-box; }
.ct-shell { max-width: 70rem; margin-inline: auto; padding: 2rem 1rem 4rem; }
.ct-entry { max-width: 48rem; margin-inline: auto; overflow-wrap: anywhere; }
.ct-site h1 { font-size: clamp(2rem, 5vw, 3.25rem); line-height: 1.15; }
.ct-site h2 { line-height: 1.3; }
.ct-site a { color: var(--ct-accent); text-underline-offset: .18em; }
.ct-site a:focus-visible { outline: 3px solid currentColor; outline-offset: 4px; }
.ct-intro { font-size: 1.2rem; }
.ct-meta, .ct-site figcaption { color: var(--ct-muted); font-size: .95rem; }
.ct-notice { padding: .5rem .75rem; background: #fff3cc; color: #543c00; }
.ct-details { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: .5rem 1rem; }
.ct-details dt { font-weight: 700; }
.ct-details dd { margin: 0; }
.ct-button { display: inline-block; padding: .7rem 1rem; border: 2px solid currentColor; border-radius: .3rem; font-weight: 700; }
.ct-entry figure { margin: 0; }
.ct-entry img { display: block; max-width: 100%; height: auto; }
.ct-hero { margin-block: 2rem !important; }
.ct-gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: 1rem; }
.ct-gallery:empty { display: none; }
.ct-gallery img { width: 100%; }
.ct-site figcaption { margin-top: .5rem; }
.ct-prose { margin-block: 2rem; }
.ct-prose h2, .ct-prose h3 { margin-top: 2em; }
.ct-prose li + li { margin-top: .4em; }
.ct-prose blockquote { margin-inline: 0; padding-left: 1rem; border-left: 4px solid var(--ct-line); }
.ct-prose pre { max-width: 100%; overflow-x: auto; padding: 1rem; background: #f2f5f8; }
.ct-prose code { font-size: .9em; }
.ct-prose table { display: block; max-width: 100%; overflow-x: auto; }
.ct-author, .ct-related { border-top: 1px solid var(--ct-line); margin-top: 2rem; padding-top: 1rem; }
.ct-related { max-width: 48rem; margin-inline: auto; }
.ct-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 1.25rem; padding: 0; list-style: none; }
.ct-card { min-width: 0; padding: 1.25rem; border: 1px solid var(--ct-line); border-radius: .5rem; overflow-wrap: anywhere; }
.ct-card h2 { margin-top: 0; }
@media (max-width: 32rem) {
  .ct-details { grid-template-columns: minmax(0, 1fr); gap: .25rem; }
  .ct-details dd { margin-bottom: .75rem; }
}
```

Change the custom properties for brand colours and the widths and spacing for your design. The gallery preserves natural image proportions. If cards need uniformly cropped images, use an explicit card-image class with `aspect-ratio` and `object-fit: cover`; keep full article images uncropped when their contents matter.

The toolkit's `public/styles.css` styles the local forms. Changing it does not style event or blog pages. Only stylesheets loaded by your website's templates affect the generated site.

## Preview and publish

From a website using the configuration above:

```sh
CONTENT_TOOLS_PREVIEW=1 npx --no-install eleventy --serve
```

This includes draft and scheduled pages for review and marks preview pages noindex through the base layout. It is a local preview, not access control; do not deploy it publicly. The toolkit example's `npm run dev:example` already selects preview mode.

For public output, stop the preview, remove its generated output directory, and run Eleventy with `CONTENT_TOOLS_PREVIEW` unset or set to `0`. The plugin does not clean old preview files out of a reused output directory. In the toolkit repository, `npm run build:example` performs the clean public example build.

Check an event and a blog detail page, their listings, and the feed and sitemap output. Check a narrow viewport, visible keyboard focus, readable body line lengths, image alt text, and long links or code blocks. If a page is missing, check its draft and publication state before changing collection queries. If CSS or images are missing, check the asset copy, the generated URL, and the stylesheet link in the page head.
