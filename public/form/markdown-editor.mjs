// The Markdown fields are written in an editor that shows the Markdown as it is typed (OverType, in vendor/). Its own textarea is the form's control, so what
// is read from the field and set into it is what is saved. The toolbar has links (to a page of the site or to another site) and no image: images have their own
// fields and are not put in the text, and an image that is pasted or dropped into it is not taken (no file upload is set).
// A page that has a link form of its own (the desktop app has the editor's) gives it to the form as `options.linkTool`: it is asked with the words selected, and
// answers the Markdown of the link, or null. With none, the form below is used.
let linkTool = null;
export function useLinkTool(tool) { linkTool = typeof tool === 'function' ? tool : null; }

// The link form: its text, title and address, and whether it opens in a new tab, as the editor of a page has it. It writes the link as Markdown with the
// same marks the editor of a page writes: [text](address "title") and {target=_blank} after it.
let linkDialog;
function askForLink(start, anchor) {
  if (!linkDialog) {
    linkDialog = document.createElement('dialog');
    linkDialog.className = 'ct-link-dialog';
    linkDialog.setAttribute('aria-labelledby', 'ct-link-heading');
    const make = (tag, props = {}, ...children) => { const el = Object.assign(document.createElement(tag), props); el.append(...children); return el; };
    const input = (name, props = {}) => make('input', { name, autocomplete: 'off', ...props });
    const blank = make('label', { className: 'checkbox' }, input('blank', { type: 'checkbox' }), 'Open in a new tab');
    const actions = make('div', { className: 'ct-link-actions' },
      make('button', { value: 'cancel', type: 'submit', formNoValidate: true }, 'Cancel'), make('button', { value: 'ok', type: 'submit', className: 'primary' }, 'Insert link'));
    linkDialog.append(make('form', { method: 'dialog' },
      make('h2', { id: 'ct-link-heading' }, 'Link'),
      make('label', {}, 'Link text', input('text')),
      make('label', {}, 'Title', input('title')),
      make('div', { className: 'with-toggle' },
        make('div', { className: 'field-head' }, make('label', { htmlFor: 'ct-link-url' }, 'URL'), blank),
        input('url', { id: 'ct-link-url', inputMode: 'url' }), make('small', { className: 'ct-link-error' })),
      actions));
    // In the form, so the form's own rules are the ones that reach it.
    (anchor.closest('.ct-form') ?? document.body).append(linkDialog);
  }
  const form = linkDialog.querySelector('form'), error = linkDialog.querySelector('.ct-link-error');
  form.elements.text.value = start.text; form.elements.title.value = ''; form.elements.url.value = ''; form.elements.blank.checked = false; error.textContent = '';
  form.elements.url.oninput = () => { error.textContent = ''; };
  linkDialog.returnValue = 'cancel';
  return new Promise(resolve => {
    const done = () => { form.removeEventListener('submit', check); linkDialog.removeEventListener('close', done); resolve(linkDialog.returnValue === 'ok' ? { text: form.elements.text.value.trim(), title: form.elements.title.value.trim(), url: form.elements.url.value.trim(), blank: form.elements.blank.checked } : null); };
    // An address that is empty or has a space in it is not a link: it is said in the form, which stays open.
    const check = event => {
      if (event.submitter?.value !== 'ok') return;
      const url = form.elements.url.value.trim();
      if (!url || /\s/.test(url)) { event.preventDefault(); error.textContent = url ? 'An address has no spaces in it.' : 'Write the address of the page or file.'; form.elements.url.focus(); }
    };
    form.addEventListener('submit', check); linkDialog.addEventListener('close', done);
    linkDialog.showModal();
    (start.text ? form.elements.url : form.elements.text).focus();
  });
}

function linkMarkdown({ text, title, url, blank }) {
  const label = (text || url).replaceAll(']', '').replaceAll('\n', ' ');
  const quoted = title ? ` "${title.replaceAll('"', '\\"')}"` : '';
  return `[${label}](${url}${quoted})${blank ? '{target=_blank}' : ''}`;
}

export function markdownEditor(field, label) {
  const caption = document.createElement('span'); caption.id = `label-${field.key}`; caption.textContent = field.label; label.append(caption);
  const host = document.createElement('div'); host.className = 'markdown-editor'; label.append(host);
  const b = window.toolbarButtons;
  // The link button, and its shortcut, ask in the form above in place of putting empty brackets into the text.
  const link = { ...b.link, action: async ({ editor }) => {
    const area = editor.textarea, from = area.selectionStart, to = area.selectionEnd;
    const selected = area.value.slice(from, to);
    let markup = null;
    if (linkTool) markup = await linkTool({ selected });
    else { const answer = await askForLink({ text: selected }, area); markup = answer && linkMarkdown(answer); }
    area.focus();
    if (!markup) return;
    area.setRangeText(markup, from, to, 'end');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  } };
  const [editor] = new OverType(host, {
    toolbar: true, toolbarButtons: [b.bold, b.italic, b.code, b.separator, link, b.separator, b.h2, b.h3, b.separator, b.bulletList, b.orderedList, b.quote],
    autoResize: true, minHeight: '18rem', maxHeight: '70vh', spellcheck: true,
    textareaProps: { id: `field-${field.key}`, name: field.key, 'aria-labelledby': caption.id }
  });
  const area = editor.textarea, native = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  let last = '';
  // A value set from the code (a record loaded, a new draft) shows in the editor, and is not a change the reader made.
  Object.defineProperty(area, 'value', { configurable: true, get() { return native.get.call(this); }, set(value) { last = String(value); native.set.call(this, value); editor.updatePreview(); } });
  // The box is sized to its text when the text is set, and a box that is in a tab not shown has no size to measure, so it is sized again when it is shown.
  let shown = false;
  new ResizeObserver(() => { const now = host.offsetWidth > 0; if (now && !shown) { editor.updatePreview(); editor._updateAutoHeight?.(); } shown = now; }).observe(host);
  // A change made by a toolbar button is told to the form like typing is.
  editor.options.onChange = value => { if (value !== last) { last = value; area.dispatchEvent(new Event('input', { bubbles: true })); } };
  return area;
}
