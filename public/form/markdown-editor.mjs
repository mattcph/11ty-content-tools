// The Markdown fields are written in an editor that shows the Markdown as it is typed (OverType, in vendor/). Its own textarea is the form's control, so what
// is read from the field and set into it is what is saved. The toolbar has links (to a page of the site or to another site) and no image: images have their own
// fields and are not put in the text, and an image that is pasted or dropped into it is not taken (no file upload is set).
export function markdownEditor(field, label) {
  const caption = document.createElement('span'); caption.id = `label-${field.key}`; caption.textContent = field.label; label.append(caption);
  const host = document.createElement('div'); host.className = 'markdown-editor'; label.append(host);
  const b = window.toolbarButtons;
  const [editor] = new OverType(host, {
    toolbar: true, toolbarButtons: [b.bold, b.italic, b.code, b.separator, b.link, b.separator, b.h2, b.h3, b.separator, b.bulletList, b.orderedList, b.quote, b.separator, b.viewMode],
    autoResize: true, minHeight: '18rem', spellcheck: true,
    textareaProps: { id: `field-${field.key}`, name: field.key, 'aria-labelledby': caption.id }
  });
  const area = editor.textarea, native = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  let last = '';
  // A value set from the code (a record loaded, a new draft) shows in the editor, and is not a change the reader made.
  Object.defineProperty(area, 'value', { configurable: true, get() { return native.get.call(this); }, set(value) { last = String(value); native.set.call(this, value); editor.updatePreview(); } });
  // A change made by a toolbar button is told to the form like typing is.
  editor.options.onChange = value => { if (value !== last) { last = value; area.dispatchEvent(new Event('input', { bubbles: true })); } };
  return area;
}
