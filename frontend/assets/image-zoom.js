(() => {
  const links = document.querySelectorAll("[data-image-zoom], [data-product-zoom]");
  if (!links.length) return;

  const dialog = document.createElement("dialog");
  dialog.className = "image-lightbox";
  dialog.setAttribute("aria-label", "Larger image");

  const stage = document.createElement("div");
  stage.className = "image-lightbox-stage";

  const image = document.createElement("img");
  image.setAttribute("alt", "");

  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "image-lightbox-dismiss";
  dismiss.setAttribute("aria-label", "Close larger image");

  stage.append(image, dismiss);
  dialog.append(stage);
  document.body.append(dialog);

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let closing = false;
  let closeTimer = 0;

  const finishClose = () => {
    window.clearTimeout(closeTimer);
    dialog.removeEventListener("transitionend", onCloseEnd);
    if (dialog.open) dialog.close();
    closing = false;
  };

  const onCloseEnd = (event) => {
    if (event.target !== dialog || event.propertyName !== "opacity") return;
    finishClose();
  };

  const close = () => {
    if (!dialog.open || closing) return;
    closing = true;
    dialog.classList.remove("is-open");
    if (reducedMotion.matches) {
      finishClose();
      return;
    }
    dialog.addEventListener("transitionend", onCloseEnd);
    closeTimer = window.setTimeout(finishClose, 400);
  };

  const open = (link) => {
    if (closing) return;
    const preview = link.closest("figure")?.querySelector("img");
    image.src = link.href;
    image.alt = preview?.alt || "";
    if (!dialog.open) dialog.showModal();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        dialog.classList.add("is-open");
      });
    });
    dismiss.focus({ preventScroll: true });
  };

  for (const link of links) {
    const figure = link.closest("figure");
    link.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      open(link);
    });
    figure?.addEventListener("click", (event) => {
      if (event.target.closest("a:not([data-image-zoom]):not([data-product-zoom])")) return;
      event.preventDefault();
      open(link);
    });
  }

  dialog.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => {
    dialog.classList.remove("is-open");
    closing = false;
    image.removeAttribute("src");
    image.alt = "";
  });
})();
