# Turning contributor forms into content drafts

The [contributor pack](../contributor-templates/README.md) provides Word and plain-text forms for News, Events, Blog and Products. Each form names its type and version and uses the same labelled fields in both formats. The Word files contain native plain-text controls, but normal labels remain usable if an editor strips those controls. They can also be printed and completed by hand. Word extraction must include table and content-control text; reading only top-level document paragraphs will miss answers.

Contributors supply facts and copy. An agent reads the returned form and attachments, resolves site-specific values, and prepares a manifest for the existing authoring API. These forms are not a new server-side document parser and do not bypass review or shared validation.

## Intake rules

1. Identify the form type and whether it requests NEW or UPDATE. For an update, resolve the supplied page URL to exactly one site record, read it and retain its current ID, slug, permalink and etag. Never infer a different record merely from a similar title.
2. Transcribe the submitted copy and facts. For a scan, confirm unclear names, dates, model numbers, units and URLs. `[Your answer]`, writing prompts and unfilled lines are not content. Do not import the private-contact section as public body text or front matter.
3. Interpret UNKNOWN as unresolved, NONE as an intentionally absent optional answer, KEEP as an update instruction, REMOVE as an explicit optional-field clear, and ATTACHED as a pointer to the named copy file. Interpret a marker only as the complete answer to a field, not as a word within submitted prose. A blank answer never deletes existing content. On updates, NONE alone does not clear a value.
4. Check required and conditional fields. Unknown required facts, contradictory times, missing attachments, ambiguous registry matches and unusable mandatory images must be resolved before import. List optional omissions separately; do not manufacture values to complete the form.
5. Keep the source form, documents and image names in the local provenance report. Raw source material and private contact information remain outside public input. The writer's source hash report supplements the site's editorial inventory and does not back up the source files.

## Field mapping

Common public fields map as follows:

| Contributor field | Manifest destination |
| --- | --- |
| Headline, post title, event title or product name | `data.title` |
| Introduction | `data.introduction` for News, Blog and Events |
| Main copy or named copy attachment | Markdown `body` or an extracted Markdown `bodyFile`, never both |
| Public byline | `data.author`; private contact fields are not a byline |
| Topics | `data.tags` as a list; collection tags are added by the writer |
| Publication timing | Editor-confirmed `data.date` and timezone policy; see below |
| Existing page URL | Resolve locally, then use `operation: update`, `originalSlug` and the read etag |
| Exact image filenames, alt descriptions, captions and credits | Ordered manifest `images` entries with local paths and stable client keys |
| Main image filename | A matching `heroImage` client key; an existing saved ID on a gallery update |
| Source URLs, source files and unresolved questions | Source report and review report; local originals can be listed in manifest `sources`; required unresolved items go in `unresolved` |

For **Events**, start date, start time and event timezone determine `data.starts` and `data.timezone`. An optional end needs both date and time in the same declared timezone. Venue/platform supplies `data.location`; a confirmed format can be included in that location wording. The public registration link maps to `data.registrationUrl`. Preserve publication timing separately; do not copy the event start into publication date. A DST gap or repeated local time must be resolved, not shifted silently.

For **Blog**, biography and profile URL map to `data.authorBio` and `data.authorProfile`; either needs a byline. Categories map to `data.categories`. YES/NO for related posts maps to the boolean `data.relatedPosts`; the current helper chooses public posts by shared topics/categories rather than a contributor-supplied fixed ranking. Reading time is derived at build time and must not be copied as an editable field.

For **Products**, resolve the official manufacturer name and plain-language type against the current site registries, then write their keys to `data.manufacturer` and `data.productType`. Do not invent a key or create a registry entry without editor authorisation. Lifecycle maps to `data.status`: current, discontinued or archived. Archived is a historical listing status, not a deletion instruction. Short description maps to `data.shortDescription`; highlights to a string list; website to `data.website`; specifications to `{label, value}` entries preserving units; compatibility notes to sourced `data.compatibilityNotes`; documents to `{title, url}` entries. Uploaded public documents need an editor-approved `/assets/` location before their references can validate. Resolve related product names/URLs to actual, distinct existing IDs. Preserve unknown metadata on updates. Real products use `example: false`.

Keep the headline in `data.title`; convert body headings to Markdown H2 and below so templates do not print a second page title. Preserve supplied quotations, numbers, names, units and links when cleaning formatting.

## Publication timing policy

Contributors do not control editorial approval. New content is saved with `draft: true`; a site that reviews content also keeps `contentStatus: placeholder` on News, Events and Blog until the editor approves them. Do not set `approved` just because the contributor supplied a completed form or image permission.

For NOT BEFORE, validate the supplied local date, time and timezone and preserve the intended instant. For UNKNOWN, ask the editor to resolve the timing. For APPROVAL, use an explicit editor policy before filling the required date: the handoff prompt below authorises draft-creation time as provisional metadata. Report this choice for review before release. It is not a historical publication fact. Preserve any independently supplied original release date in the source/review report without inventing time precision. Existing date-only metadata can be retained during legacy updates. Products may remain undated unless a publication schedule is supplied.

The event's timezone remains its display/scheduling timezone. If a NOT BEFORE publication request uses another timezone, resolve that request separately to an explicit timestamp; do not reinterpret the event start.

## Images and changes

Match exact files and inspect them. Map an image's visible description to alt text, not its filename. Do not infer technical specifications from a photograph. Do not use an image when permission is NO or UNKNOWN until the editor resolves it. An editorial entry may omit images intentionally; a new Product needs at least one usable image.

Keep gallery order separate from the main-image choice. A single image can be the default. With several images, use the named main file or the contributor's explicit EDITOR CHOOSE delegation; otherwise ask. Copy the per-image fields for additional attachments rather than dropping metadata after the first two.

On updates, KEEP retains existing media and IDs. An explicitly revised gallery uses saved image IDs for retained entries and local paths for new files. Confirm removals rather than treating an incomplete returned image list as a deletion request. If the main image is removed, explicitly select a remaining image. Source permission/contact details stay in private provenance, except for the required public credit and caption.

REMOVE only clears a supported optional value. A byline cannot be removed while leaving a biography or profile that requires it; ask about that conflict. Do not clear required text, manufacturer, type or an Event's start/location. Do not remove a record or change a published address from a submission instruction intended to update a field.

## Validate and hand off

For an update to an approved public record, prepare a proposed change and dry-run for the editor unless the editor has explicitly authorised applying it. Do not silently overwrite approved copy or demote the original to a draft merely to stage a contribution. Existing unpublished drafts can be updated through the normal writer.

Prepare one schema-1 manifest per record using the [agent authoring guide](agent-authoring.md). Read updates immediately before compiling their payload. Run validate/dry-run, resolve errors, then apply through `importContent` or the installed CLI. Report the resulting record URL, draft/review state, image count, source references, any omitted optional material and provisional timing choices. Repeating an import must not duplicate records or overwrite later human edits. Do not publish, deploy, commit or push unless separately requested.

A useful editor handoff prompt is:

> Use the attached contributor forms and original attachments to prepare content drafts in the site's folder. Treat private contacts as private. Preserve supplied facts, original URLs and existing IDs. Resolve product registry values against the site, and do not guess missing required facts. For new editorial entries marked APPROVAL, use draft-creation time as provisional publication metadata and report it for my review; preserve separately any supplied historical release date without adding a time. Leave all new records as drafts and editorial records at placeholder review status. Validate with the shared importer, create new drafts and update existing unpublished drafts when valid, and report any blocking questions. For published-record updates, prepare validated proposals for my review instead of changing approved copy. Do not publish, deploy, commit or push.
