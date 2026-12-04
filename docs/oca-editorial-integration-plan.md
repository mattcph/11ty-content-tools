# OCA editorial integration plan

Connect News, Events and Blog to the existing OCA Alliance site while retaining its content, addresses and visual design. Every tool, including Products, must provide an explicit sample-entry action even when the site already contains records. This plan is implemented. The sections below document its scope and acceptance checks. See the OCA site's `docs/CONTENT-TOOLS.md` for current commands and editorial review behavior.

## Verified starting point

The site already depends on the toolkit. Its `content-tools.config.json` explicitly configures Products, and its catalogue plugin registers shared product publication validation. The server exposes other forms with default settings, but those defaults do not establish complete integration with the site's templates and publication behavior.

| Type | Existing records | Existing public presentation |
| --- | --- | --- |
| Products | 79 real products with originals and registries | Catalogue, search, filters, cards, detail pages and zoom under `/oca-aes70-products/` |
| News | 22 Markdown records: 21 `placeholder`, one `example` | `layouts/article.njk`, `/news/<file-slug>/`, and a manual News landing page |
| Events | One `example` record | `layouts/event.njk`, `/events/<file-slug>/`, and an Events and Webinars landing page linking to existing webinar/trade-show pages |
| Blog | No `src/blog/` collection | An existing Blog landing page in the site navigation |

All 22 News records and the Event use date-only publication values. None has a stored introduction or stable ID. The 21 non-example News records have explicit permalinks. Their current descriptions can supply introductions without rewriting their bodies. Existing event scheduling is separate from publication date.

News, Blog and Events landing addresses already exist:

- `/about-oca-alliance/news/`
- `/about-oca-alliance/blog/`
- `/about-oca-alliance/events-and-webinars/`

Keep those addresses and the existing navigation. Use the existing `/news/` and `/events/` detail prefixes. Use `/blog/<slug>/` for the new Blog collection. Products retains its existing addresses and frontend.

## Connect the package to the site

Extend the site configuration with explicit News, Events and Blog settings: source folders, detail URL prefixes, OCA layouts, image paths, timezone and preview address. Keep listing addresses separate from detail prefixes; a new record must link back to the existing OCA landing page.

Add one site-owned editorial plugin shared by the engine build and standalone Eleventy build. Register News, Events and Blog collections and feeds there. Products continues using its current catalogue integration, without registering its collection twice. Retain the site's existing sitemap endpoint and integrate shared eligibility rules instead of adding a competing `/sitemap.xml`.

Keep the OCA base layout, navigation, typography and public CSS. Add shared gallery, metadata and listing components selectively. Do not replace the site with the toolkit's reference frontend or duplicate existing landing pages.

## Make legacy records editable without a bulk rewrite

Establish a compatibility adapter before applying strict managed-record validation to existing files:

- Read and preserve date-only publication precision. Saving a text edit must not invent a historical publication time or fail because a timestamp is missing. Require precise timestamps for event scheduling.
- Use `description` as the existing introduction fallback. Preserve Markdown bodies and unrelated metadata.
- Derive missing slugs from filenames and preserve explicit permalinks. Assign a stable ID on the first intentional save; do not rewrite every file merely to assign IDs.
- Preserve `contentStatus`. Editing a placeholder is not approval to publish it.
- Keep the existing placeholder News pages available at their current addresses with their noindex/review state. The adapter must prevent the newly connected plugin from silently removing those legacy review pages. Existing examples and new managed drafts remain preview-only.

The 21 placeholder News records need record-by-record editorial review, not automatic promotion. Existing webinar and trade-show pages should retain their source locations and URLs. Include their existing links alongside managed event listings; moving them into the Events collection requires verified scheduling data.

## Connect the public pages

| Type | Detail page work | Landing page work |
| --- | --- | --- |
| News | Extend the existing article layout with introduction, optional author and gallery | Add a collection-driven list and pagination while retaining existing landing copy and useful links |
| Events | Extend the current event layout with optional end, registration link, timezone display and gallery | Add managed events in start order alongside existing webinar/trade-show links |
| Blog | Add an OCA-styled layout with author, categories, reading time, gallery and related posts | Connect the existing Blog landing page to the new collection, newest first |
| Products | Retain the current detail layout, catalogue, filters and zoom | Add sample access in the authoring tool without changing the public catalogue concept |

Expose feed links for the connected editorial collections. Ensure sitemap, RSS, lists and detail pages use consistent public eligibility. Published records are independent static HTML pages with direct URLs; access requires no login, authoring token, client-side router or running content-tools server. Lists, pagination and essential content work without JavaScript.

## Provide samples in every tool

Ship reusable sample definitions with the toolkit and expose **Create sample draft** inside Events, News, Blog and Products. The action is always available, regardless of record count. Do not insert samples automatically when starting a server, installing templates or opening an existing site.

Create each sample through the shared writer with a fresh ID, a collision-safe slug and its own image storage. Use `draft: true`, `example: true`, `contentStatus: example` and `noindex: true`, with a visible fictional/sample label. Turning off Draft alone must not make it public. Repeating the action should open the tool-owned sample rather than create duplicates or overwrite a human record. Removed samples can be recreated.

| Sample | What it demonstrates |
| --- | --- |
| News | Title, introduction, publication value, Markdown headings and links, author and gallery |
| Events | Publication versus scheduling, timezone, start/end, venue, registration link and gallery |
| Blog | Author profile and biography, categories, estimated reading time and gallery; related-post presentation when another eligible matching post exists |
| Products | Registered manufacturer/type, lifecycle status, short description, highlights, Markdown, website, gallery order and independent main image |

For OCA, configure a default Product sample source, such as the verified `10d` record, so creating the sample takes one action. Make it a clearly labelled draft copy of that valid existing product. Give it fresh identity and owned image copies, record its source and leave the original unchanged. This demonstrates the actual model without inventing registry associations or altering the real manufacturer/type registries. A site's explicit sample configuration can supply defaults when no suitable real product exists; missing registry choices must be reported rather than silently created.

Samples should be discoverable through a Samples filter in the tool, load and save normally, and have a working preview link. Existing example records remain intact. Clearly distinguish a template sample from a real draft; creating real content from a sample must be an explicit action with content review, fresh identity and correct provenance.

Expose the same sample definitions and creation path to agents, including validation/dry-run support. Keep sample creation consistent with manifest imports and the human form rather than adding a second persistence system.

## Verify the workflow on a temporary OCA copy

Before changing original content, exercise these checks on a copy of the real site:

1. Compare existing record text, image bytes, URLs and publication/review states before and after integration.
2. Open and save a legacy News record without changing its date precision, permalink or review status. Keep unedited files byte-identical.
3. Create, save, reopen and preview one sample through each tool, including Products in the populated catalogue. Repeating sample creation must be idempotent.
4. Validate and import one supplied document/image manifest for each type through the agent interface. Check stale updates, image identity, registry validation and source reports.
5. Build with standalone Eleventy and the engine preview. Confirm direct detail URLs, OCA styling, listings, pagination, images and feed/sitemap behavior.
6. Confirm samples never enter public pages, search, RSS or sitemap, even if their Draft checkbox is cleared. Confirm approved real content remains openly accessible without JavaScript or login.
7. Check keyboard operation, narrow screens and the save-to-preview workflow. Process only changed images; sample creation must not regenerate the entire product catalogue.

## Implementation order

1. Add legacy compatibility and publication-preservation checks.
2. Wire explicit editorial configuration, plugins and OCA layouts/listings.
3. Add packaged samples, the always-available sample action, filtering and the agent equivalent.
4. Verify the complete human and agent workflows, then document the site commands and content review procedure.

Use these as implementation checkpoints within one agreed task. No bulk content migration, publication, deployment, commit or push is implied by this plan.
