# Agent assisted content entry

Agents can turn supplied documents and images into Products, Events, Blog or Basic News using the same writer as the human forms. Document interpretation happens in the agent; the import command validates explicit structured values and local files. It does not call an AI service or require a running authoring server.

Examples use the installed `content-tools` executable. For a site-local development dependency, prefix commands with `npx --no-install`.

## Prepare the supplied material

Read the document and inspect the supplied images. Extract the title, summary and Markdown body without inventing specifications, compatibility claims, venues, publication dates or authors. For Products, resolve manufacturer and type values against the site's registries. Preserve existing spelling and keys when updating a record.

Use the schema command to discover fields and registry choices:

```sh
content-tools schema --site /path/to/site --collection products --json
content-tools list --site /path/to/site --collection products --json
```

Collection names are `products`, `events`, `blog` and `news`; `basic-news` is an alias for `news`. Events requires publication date, timezone, start and location. News and Blog require publication date, timezone, introduction and body. Products requires manufacturer, type, lifecycle status, short description, body and at least one image; publication date is optional. Blog author profiles or biographies require an author name.

Images must have meaningful alt text. A product name alone may identify an image, but do not infer technical details from an unclear photograph. Put unresolved required facts in the report instead of guessing them. Optional fields without evidence can be omitted.

## Create a manifest

Keep the source document, images and import manifest together. Relative file paths resolve from the manifest's folder, independently of the current working directory. `bodyFile` should be an extracted Markdown document; agents should read PDF or Word sources with the appropriate document tools before preparing that Markdown. Original source documents can be listed separately under `sources`.

An illustrative `import.json`:

```json
{
  "schema": 1,
  "collection": "products",
  "operation": "create",
  "data": {
    "title": "Fictional template product",
    "slug": "fictional-template-product",
    "manufacturer": "template-review",
    "productType": "template",
    "status": "current",
    "shortDescription": "A fictional record for reviewing the template.",
    "highlights": ["First supplied highlight", "Second supplied highlight"],
    "draft": true,
    "example": true
  },
  "bodyFile": "description.md",
  "sources": ["supplied-document.pdf"],
  "images": [
    { "key": "front", "path": "front.jpg", "alt": "Front view of the fictional product" },
    { "key": "rear", "path": "rear.jpg", "alt": "Rear view of the fictional product" }
  ],
  "heroImage": "front",
  "unresolved": []
}
```

The example's keys match the toolkit example registry. Use the actual site's registered keys and supplied copy for a real record, and set `example: false` for real Products. New records default to drafts. Supplying `draft: false` explicitly changes public eligibility; do so only when publication is intended.

`body` can contain Markdown directly instead of `bodyFile`. Do not supply both. `images` is ordered; `heroImage` selects a distinct image `key` independently of that order. Captions and credits are optional. IDs, derivative paths and update timestamps are managed by the writer and must not be supplied in `data`.

## Validate and apply

```sh
content-tools validate --site /path/to/site --input import.json --json
content-tools import --site /path/to/site --input import.json --dry-run --json
content-tools import --site /path/to/site --input import.json --json
```

Both validation forms check required fields, registry keys, dates, image bytes, dimensions, alt text and main-image selection. They do not modify content or public media. They briefly use the site's local lock and staging area, then clean up. Image validation does not generate WebP derivatives. Imports validate again when applying; a dry run does not reserve a record or bypass later stale-edit checks.

Commands return JSON. Failures return a JSON error on stderr and a nonzero exit code. Nonempty `unresolved` lists block import. A successful import reports the collection, slug, URL, draft state, image count and current `etag`.

Creating the same manifest again detects its content fingerprint and reports `alreadyImported` instead of duplicating or overwriting the record. A different create manifest targeting an existing slug is refused. Repeating an earlier create does not overwrite later human edits.

Source names and hashes are saved transactionally under `content-sources/<collection>/<record-key>.json`, outside Eleventy's input. The report does not publish or copy the raw source documents. Retain the supplied files in the site's established source/provenance archive if they need to be kept; the hash report is not a backup. Site-specific editorial inventories still need their required provenance entries.

## Update an existing record

First read the current record:

```sh
content-tools read --site /path/to/site --collection products --slug existing-product --json
```

Use `operation: "update"`, `originalSlug` and the returned `etag` in the manifest. `data` may contain only fields being changed; include the revised Markdown as `body` or `bodyFile`. Unknown metadata and the existing ID survive. Published slugs remain fixed.

Omit `images` to preserve the gallery and its default. To edit or reorder existing images, use their IDs from the read result, for example `{ "id": "saved-image-id", "alt": "Revised description" }`. To add an image, provide a new `path` and `key`. When replacing the gallery or removing its previous main image, explicitly select a remaining ID or new key with `heroImage`.

The writer rejects an outdated `etag`. Read the current record, reconcile the external change and prepare a fresh update instead of retrying an old payload blindly.

## Remove and restore Products

```sh
content-tools remove --site /path/to/site --collection products --slug existing-product --etag CURRENT_ETAG --json
content-tools archives --site /path/to/site --collection products --json
content-tools restore --site /path/to/site --collection products --archive ARCHIVE_ID --json
```

Removal archives the saved record, owned images and source report. Restoration refuses to overwrite an existing record or media folder. These commands apply immediately; `--dry-run` is rejected for removal and restore. Product lifecycle status `archived` is independent of removal and can remain public.

## Use the writer from code

`11ty-content-tools/authoring` exports `importContent`, configuration loaders, `listRecords`, `readRecord`, `saveRecord` and the product archive functions. `saveRecord` accepts the same payload as the local form: `data`, Markdown `body`, `images`, `heroImage`, and, for updates, `originalSlug` and `etag`. Its `{ dryRun: true }` option performs validation without committing content. Keep imports on this API so validation, transaction recovery and image identities remain consistent.

## Samples

Use `content-tools sample --collection <type> --site <folder> --dry-run --json` to validate the configured sample and omit `--dry-run` to create or open it. This works even when the collection already contains records. `content-tools draft-from-sample --collection <type> --site <folder> --slug <sample-slug> --json` creates a separate real draft with fresh identity and owned image copies. Both commands also support dry runs.

Samples are permanently excluded from public output through protected fixture metadata. Editing their draft or example fields through an import does not release them. Real drafts created from samples still need content review; a site can require `contentStatus: approved` and `draft: false` for public editorial records. Existing date-only values can be preserved on legacy updates; do not invent a historical publication time.
