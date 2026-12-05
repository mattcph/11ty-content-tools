// A question the reader answers. In SCMS the form is shown in the app's own window, where the browser's confirm box is not one the reader can answer, so there
// the question is asked in the page itself (`inPage`); anywhere else it is the browser's own.
export function createAsk(host, inPage) {
  return function ask(text, okLabel = 'OK') {
    if (!inPage) return Promise.resolve(confirm(text));
    const box = host.querySelector('#ask');
    host.querySelector('#ask-text').textContent = text; host.querySelector('#ask-ok').textContent = okLabel; box.returnValue = 'cancel';
    return new Promise(resolve => { box.addEventListener('close', () => resolve(box.returnValue === 'ok'), { once: true }); box.showModal(); });
  };
}
