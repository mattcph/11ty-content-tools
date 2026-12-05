// What the form is made of, as the page that mounts it is given it: the line for an error, the workspace (the list of entries, the editor and its sections),
// and the box that asks a question in the page. It is parsed, not run, and holds no text of any entry.
export const markup = `<p id="error" class="ct-error" role="alert"></p>
<div id="workspace" hidden>
<div class="record-search"><label>Find records<input id="record-search" type="search" placeholder="Name, manufacturer or type"></label><label>Filter records<select id="record-filter"><option value="">All records</option></select></label><p id="record-count"></p></div>
<section class="open-row" aria-label="Open content"><label><span id="existing-label">Existing item</span><select id="records"><option value="">Choose an item</option></select></label><button id="load" type="button">Load item</button><button id="new" type="button">New item</button><button id="create-sample" type="button">Create sample draft</button></section>
<aside id="recovery" class="ct-notice" hidden>Unsaved changes are available from this session. <button id="restore-draft" type="button">Restore unsaved changes</button> <button id="discard-draft" type="button">Discard recovery copy</button></aside>
<details id="archive-panel" hidden><summary>Removed products</summary><label>Archived product<select id="archived-records"></select></label><button type="button" id="restore-product">Restore product</button></details>
<aside id="sample-notice" class="ct-notice" hidden><p>This is a sample. It stays out of public pages even if Draft is turned off.</p><button id="draft-from-sample" type="button">Use as new draft</button></aside>
<div id="date-choices"></div>
<form id="editor" novalidate hidden><fieldset id="editing-fields">
<nav aria-label="Editor sections"><button type="button" data-section="details" aria-pressed="true">1. Details</button><button type="button" data-section="text" aria-pressed="false">2. Text</button><button type="button" data-section="images" aria-pressed="false">3. Images</button><button type="button" data-section="review" aria-pressed="false">4. Review &amp; save</button></nav>
<section id="details" aria-label="Content details"><div class="fields"></div><details id="product-actions" hidden><summary>Add manufacturer</summary><label>New manufacturer key<input id="manufacturer-key" placeholder="manufacturer-key"></label><label>New manufacturer name<input id="manufacturer-name"></label><button id="add-manufacturer" type="button">Add manufacturer</button></details></section>
<section id="text" aria-label="Content text" hidden><div class="fields"></div></section>
<section id="images" class="ct-dropzone" aria-label="Content images" hidden><h2>Images</h2><p id="legacy-image" hidden>The existing single image is preserved. Adding a gallery replaces its main-image selection.</p><label>Add images<input type="file" id="upload" accept="image/jpeg,image/png,image/webp,image/gif" multiple></label><p id="image-limit"></p><p id="image-help">Choose the default image independently of gallery order. Add alt text for every image.</p><div id="image-list"></div></section>
<section id="review" aria-label="Review content" hidden><h2 id="review-title">Review content</h2><dl id="review-details"></dl><h3>Content</h3><pre id="review-body"></pre></section>
<footer><p id="status" role="status" aria-live="polite"></p><button id="save" class="primary" type="submit">Save item</button><button id="archive-product" type="button" hidden disabled>Remove product</button><a id="preview-record" target="_blank" rel="noopener" hidden>Preview this page</a></footer>
</fieldset></form>
</div>
<dialog id="ask" aria-labelledby="ask-text"><form method="dialog"><p id="ask-text"></p><p><button value="cancel" id="ask-cancel">Cancel</button> <button value="ok" id="ask-ok" class="primary">OK</button></p></form></dialog>`;
