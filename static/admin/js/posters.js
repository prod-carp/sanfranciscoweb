import { apiFetch, expectedEnvironment } from "./backend.js";

const endpoint = "/api/admin/posters";
const publicationLabels = {
  queued: "PR en preparación", pr_open: "PR pendiente de incorporar", published: "Publicado en GitHub",
  failed: "Error de publicación", removed: "Retirado", abandoned: "Subida incompleta"
};
const generationLabels = {
  not_requested: "IA desactivada", queued: "IA en cola", analyzing: "Interpretando cartel",
  writing: "Redactando artículo", completed: "Generación completada", error: "Error de generación"
};
const articleLabels = {
  pending: "Pendiente de revisión", publishing: "Creando PR de artículo",
  approved: "PR de artículo creada", published: "Artículo publicado"
};
const types = { FIX: "Fijo", TEMP: "Temporal", ROT: "Rotatorio" };

export async function posterRequest(user, path = "", { method = "GET", data, signal, asImage = false } = {}) {
  const headers = { Authorization: "Bearer " + await user.getIdToken() };
  const multipart = data instanceof FormData;
  if (data && !multipart) headers["Content-Type"] = "application/json";
  const response = await apiFetch(endpoint + path, {
    method, headers, signal, cache: "no-store",
    body: data && (multipart ? data : JSON.stringify(data))
  });
  if (response.ok && asImage) return response.blob();
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || "No se pudo completar la operación del cartel."), result);
  return result;
}

function syncType(form, today) {
  const temporary = form.elements.type.value === "TEMP";
  const { position, expiresOn } = form.elements;
  position.disabled = temporary;
  position.required = !temporary;
  form.querySelector("[data-poster-position]").hidden = temporary;
  expiresOn.disabled = !temporary;
  expiresOn.required = temporary;
  expiresOn.min = today;
  form.querySelector("[data-poster-expiration]").hidden = !temporary;
}

function attributes(form) {
  const { name, type, position, expiresOn } = form.elements;
  return { name: name.value, type: type.value, position: position.value, expiresOn: expiresOn.value };
}

async function optimize(image, file, settings) {
  if (file.size > settings.maxBytes) throw new Error("La imagen supera el tamaño máximo admitido.");
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (Math.max(width, height) > settings.maxSide || width * height > settings.maxPixels) {
    throw new Error("La imagen supera la resolución máxima admitida.");
  }
  const scale = Math.min(1, settings.outputSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No se pudo preparar la conversión de la imagen.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", settings.quality));
  if (blob?.type !== "image/webp") throw new Error("Este navegador no ha podido convertir la imagen a WebP.");
  if (blob.size > settings.maxOptimizedBytes) throw new Error("El WebP supera el tamaño máximo de publicación.");
  return { blob, width: canvas.width, height: canvas.height };
}

function item(tag, content, parent) {
  const node = document.createElement(tag);
  node.textContent = content;
  parent.append(node);
  return node;
}

function action(label, parent, handler, href) {
  const node = item(href ? "a" : "button", label, parent);
  node.className = "review-button";
  if (href) {
    node.href = href;
  } else {
    node.type = "button";
    node.onclick = handler;
  }
}

export function activatePosters(user, refreshReviews) {
  const abort = new AbortController();
  const { signal } = abort;
  const find = id => document.getElementById(id);
  const trigger = find("open-posters");
  const panel = find("poster-panel");
  const form = find("poster-form");
  const fields = find("poster-fields");
  const preview = find("poster-preview");
  const previewImage = preview.querySelector("img");
  const confirmation = find("poster-confirmation");
  const confirmButton = find("confirm-poster");
  const filename = find("poster-filename");
  const feedback = find("poster-feedback");
  const list = find("poster-list");
  const dialog = find("poster-edit");
  const editForm = find("poster-edit-form");
  const editFeedback = find("poster-edit-feedback");
  const editFields = editForm.querySelector("fieldset");
  const instructions = form.elements.instructions;
  let settings;
  let today;
  let currentImage;
  let imageUrl;
  let approvedName;
  let replacement;
  let requestId;
  let editing;
  let lastSnapshot;
  let updates;
  let refreshing = false;
  let busy = false;

  function on(node, event, handler) {
    node.addEventListener(event, handler, { signal });
  }
  function request(path, options) {
    return posterRequest(user, path, { ...options, signal });
  }
  function showMessage(message) {
    feedback.textContent = message;
  }
  function clearConfirmation() {
    approvedName = null;
    replacement = null;
    confirmation.hidden = true;
    confirmButton.textContent = "Confirmar subida";
  }
  function clearPreview() {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    currentImage = imageUrl = null;
    preview.hidden = true;
    previewImage.removeAttribute("src");
  }
  function syncFields() {
    syncType(form, today || "");
    instructions.disabled = !form.elements.generate.checked;
    find("poster-instructions").hidden = instructions.disabled;
  }

  for (const select of [form.elements.position, editForm.elements.position]) {
    select.replaceChildren(...Array.from({ length: 99 }, (_, index) => {
      const position = String(index + 1).padStart(2, "0");
      return new Option(position, position);
    }));
  }
  form.reset();
  syncFields();
  clearConfirmation();
  clearPreview();
  showMessage("");
  list.replaceChildren();

  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const result = await request();
      settings = result.settings;
      today = result.today;
      fields.disabled = busy;
      syncFields();
      const snapshot = JSON.stringify(result.posters);
      if (snapshot !== lastSnapshot) {
        renderPosters(result.posters);
        if (result.posters.some(poster => poster.articleStatus === "pending")) refreshReviews();
        lastSnapshot = snapshot;
      }
    } finally {
      refreshing = false;
    }
  }
  function refreshWithFeedback() {
    return refresh().catch(error => showMessage(error.message));
  }

  async function changePoster(poster, actionName, method = "POST", data) {
    try {
      await request("/" + poster.id + actionName, { method, data });
      showMessage("Operación guardada.");
      lastSnapshot = null;
      await refresh();
    } catch (error) {
      showMessage(error.message);
    }
  }

  function renderPosters(posters) {
    list.replaceChildren();
    if (!posters.length) item("p", "Todavía no hay carteles gestionados desde el panel.", list);
    for (const poster of posters) {
      const card = item("article", "", list);
      card.className = "poster-row";
      item("h4", poster.name, card);
      const classification = [types[poster.type], poster.position && "posición " + poster.position,
        poster.expiresOn && "hasta el " + poster.expiresOn.split("-").reverse().join("/")].filter(Boolean).join(" · ");
      item("p", classification + " · " + poster.filename, card);
      const publication = poster.supersededAt ? "Sustituido" : poster.status === "uploading" ? "Guardando imágenes" :
        publicationLabels[poster.publication] || poster.publication;
      const cleanup = poster.publication === "removed" && poster.operation === "remove_and_delete" &&
        "Eliminación de la ficha pendiente";
      item("p", [publication, cleanup, poster.status === "expired" && "Caducado",
        generationLabels[poster.generation], articleLabels[poster.articleStatus]].filter(Boolean).join(" · "), card);
      if (poster.publicationError) item("p", poster.publicationError, card);
      if (poster.generationError) item("p", poster.generationError, card);
      const actions = item("div", "", card);
      actions.className = "poster-row-actions";
      if (poster.prUrl) {
        if (expectedEnvironment === "development" && poster.publication === "pr_open") {
          action("Simular incorporación del cartel", actions, () => changePoster(poster, "/simulate-merge"));
        } else if (expectedEnvironment !== "development") {
          action("Ver PR del cartel", actions, null, poster.prUrl);
        }
      }
      if (poster.articleId && poster.articleStatus === "pending") {
        action("Abrir revisión", actions, null, "/admin/editor/review/?id=" + encodeURIComponent(poster.articleId));
      }
      if (poster.publication === "failed") {
        action("Reintentar PR del cartel", actions, () => changePoster(poster, "/retry", "POST", { job: "publication" }));
      }
      if (poster.generation === "error" && !poster.articleId && poster.optimizedAvailable && poster.publication !== "removed") {
        action("Reintentar IA", actions, () => changePoster(poster, "/retry", "POST", { job: "generation" }));
      }
      if (poster.publication === "published" && !poster.supersededAt) {
        action("Editar atributos", actions, () => {
          editing = poster;
          editForm.elements.name.value = poster.name;
          editForm.elements.type.value = poster.type;
          editForm.elements.position.value = poster.position || "01";
          editForm.elements.expiresOn.value = poster.expiresOn || "";
          syncType(editForm, today);
          editFields.disabled = false;
          editFeedback.textContent = "";
          dialog.showModal();
        });
        action("Retirar cartel", actions, () => {
          const message = "¿Retirar " + poster.filename + "?\n\n" +
            "Cuando se incorpore la PR y termine cualquier proceso de IA o revisión activa, " +
            "se eliminará definitivamente su ficha de Carteles gestionados. Las noticias publicadas se conservarán.";
          if (window.confirm(message)) changePoster(poster, "", "DELETE");
        });
      }
    }
  }

  on(trigger, "click", async () => {
    panel.hidden = !panel.hidden;
    trigger.setAttribute("aria-expanded", String(!panel.hidden));
    clearInterval(updates);
    if (panel.hidden) return;
    find("poster-heading").focus();
    await refreshWithFeedback();
    if (!signal.aborted && !panel.hidden) updates = setInterval(refreshWithFeedback, 20_000);
  });
  on(find("refresh-posters"), "click", refreshWithFeedback);
  on(editForm.elements.type, "change", () => syncType(editForm, today));
  on(find("cancel-poster-edit"), "click", () => dialog.close());
  on(editForm, "submit", async event => {
    event.preventDefault();
    const data = attributes(editForm);
    editFields.disabled = true;
    try {
      await request("/" + editing.id, { method: "PATCH", data });
      dialog.close();
      showMessage("Cambio guardado. La PR del cartel se está preparando.");
      await refreshWithFeedback();
    } catch (error) {
      editFeedback.textContent = error.message;
    } finally {
      editFields.disabled = false;
    }
  });
  on(form, "input", () => {
    requestId = null;
    clearConfirmation();
    syncFields();
  });
  on(form.elements.original, "change", async () => {
    clearPreview();
    const file = form.elements.original.files[0];
    if (!file || !settings) return;
    const image = new Image();
    let source;
    showMessage("Preparando la imagen…");
    try {
      if (file.size > settings.maxBytes) throw new Error("La imagen supera el tamaño máximo admitido.");
      source = URL.createObjectURL(file);
      image.src = source;
      await image.decode();
      const result = await optimize(image, file, settings);
      if (signal.aborted || form.elements.original.files[0] !== file) return;
      currentImage = result.blob;
      imageUrl = URL.createObjectURL(currentImage);
      previewImage.src = imageUrl;
      preview.querySelector("figcaption").textContent = "WebP · " + result.width + " × " + result.height + " px";
      preview.hidden = false;
      showMessage("");
    } catch (error) {
      if (form.elements.original.files[0] === file) {
        showMessage(error instanceof DOMException ? "El archivo no se ha podido abrir como imagen." : error.message);
      }
    } finally {
      if (source) URL.revokeObjectURL(source);
    }
  });
  on(form, "submit", async event => {
    event.preventDefault();
    if (!currentImage) {
      showMessage("Selecciona una imagen válida y espera a que se complete la conversión.");
      return;
    }
    const expected = requestId ??= crypto.randomUUID();
    try {
      const result = await request("/preview", { method: "POST", data: attributes(form) });
      if (requestId !== expected || signal.aborted) return;
      approvedName = result.filename;
      filename.textContent = approvedName;
      confirmation.hidden = false;
      confirmButton.focus();
      showMessage("");
    } catch (error) {
      showMessage(error.message);
    }
  });
  on(find("cancel-poster"), "click", () => {
    clearConfirmation();
    form.querySelector("button[type=submit]").focus();
  });
  on(confirmButton, "click", async () => {
    if (!approvedName || !currentImage || busy) return;
    const data = new FormData(form);
    data.set("optimized", currentImage, "cartel.webp");
    data.set("requestId", requestId);
    data.set("filename", approvedName);
    data.set("generate", String(form.elements.generate.checked));
    if (replacement) data.set("replacement", replacement);
    busy = fields.disabled = confirmButton.disabled = true;
    showMessage("Guardando cartel…");
    try {
      const { poster } = await request("", { method: "POST", data });
      form.reset();
      requestId = null;
      clearConfirmation();
      clearPreview();
      showMessage(poster.status === "uploading" ? "La subida ya está en curso." : "Cartel guardado. La PR se está preparando.");
      await refreshWithFeedback();
    } catch (error) {
      if (error.filename) {
        approvedName = error.filename;
        filename.textContent = approvedName;
      }
      if (error.conflict) {
        replacement = error.conflict.version;
        confirmButton.textContent = "Confirmar sustitución";
        const linked = error.conflict.hasArticle ? " El artículo asociado se conserva." : "";
        showMessage(error.message + " Puedes sustituirlo mediante una PR o cancelar." + linked);
      } else {
        showMessage(error.message);
      }
    } finally {
      busy = fields.disabled = confirmButton.disabled = false;
      syncFields();
    }
  });
  return () => {
    abort.abort();
    clearInterval(updates);
    clearPreview();
    if (dialog.open) dialog.close();
  };
}
