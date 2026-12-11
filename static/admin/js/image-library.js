const pageSize = 12;

export function setupImageLibrary(onSelect) {
  const dialog = document.getElementById("image-library");
  const folder = document.getElementById("image-library-folder");
  const status = document.getElementById("image-library-status");
  const grid = document.getElementById("image-library-grid");
  const pages = document.getElementById("image-library-pages");
  const previous = document.getElementById("image-library-previous");
  const next = document.getElementById("image-library-next");
  const browse = document.getElementById("image-library-browse");
  const preview = document.getElementById("image-library-preview");
  const fullImage = document.getElementById("image-library-full");
  const filename = document.getElementById("image-library-filename");
  const back = document.getElementById("image-library-back");
  const collator = new Intl.Collator("es", { numeric: true });
  let folders;
  let loading = false;
  let page = 0;
  let selected = null;
  let previewTrigger;

  function showPreview(entry, trigger) {
    selected = entry;
    previewTrigger = trigger;
    fullImage.src = entry.path.split("/").map(encodeURIComponent).join("/");
    fullImage.alt = entry.name;
    filename.textContent = entry.name;
    browse.hidden = true;
    preview.hidden = false;
    back.focus();
  }

  function showBrowse() {
    selected = null;
    fullImage.removeAttribute("src");
    preview.hidden = true;
    browse.hidden = false;
  }

  function renderPage() {
    const images = folders.get(folder.value);
    const total = Math.ceil(images.length / pageSize);
    const entries = images.slice(page * pageSize, (page + 1) * pageSize);
    grid.replaceChildren();
    for (const entry of entries) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "image-library-tile";
      const image = document.createElement("img");
      image.src = entry.thumbnail;
      image.alt = "";
      image.decoding = "async";
      const label = document.createElement("span");
      label.textContent = entry.name;
      tile.append(image, label);
      tile.addEventListener("click", () => showPreview(entry, tile));
      grid.append(tile);
    }

    status.textContent = total
      ? `Página ${page + 1} de ${total} · ${images.length} imágenes`
      : "Esta carpeta no contiene imágenes. Elige otra carpeta.";
    pages.hidden = total < 2;
    previous.disabled = page === 0;
    next.disabled = page >= total - 1;
  }

  async function loadCatalog() {
    if (folders || loading) return;
    loading = true;
    status.textContent = "Cargando imágenes…";
    try {
      const response = await fetch(dialog.dataset.catalog, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error("Catálogo no disponible");
      const catalog = await response.json();
      const groups = new Map([["", []]]);
      for (const entry of catalog) {
        const segments = entry.path.slice("/assets/images/".length).split("/");
        const name = segments.pop();
        const directory = segments.join("/");
        if (!groups.has(directory)) groups.set(directory, []);
        groups.get(directory).push({ ...entry, name });
      }

      const directories = [...groups.keys()].sort(collator.compare);
      for (const directory of directories) {
        groups.get(directory).sort((a, b) => collator.compare(a.name, b.name));
        folder.add(new Option(directory ? directory.replaceAll("/", " / ") : "Imágenes (carpeta principal)", directory));
      }
      folders = groups;
      folder.disabled = false;
      renderPage();
    } catch {
      status.textContent = "No se pudo cargar la galería. Ciérrala y vuelve a abrirla para reintentar.";
    } finally {
      loading = false;
    }
  }

  document.getElementById("open-image-library").addEventListener("click", () => {
    dialog.showModal();
    void loadCatalog();
  });
  document.getElementById("close-image-library").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", showBrowse);
  folder.addEventListener("change", () => {
    page = 0;
    renderPage();
  });
  previous.addEventListener("click", () => {
    page--;
    renderPage();
    status.focus();
  });
  next.addEventListener("click", () => {
    page++;
    renderPage();
    status.focus();
  });
  back.addEventListener("click", () => {
    showBrowse();
    previewTrigger.focus();
  });
  dialog.addEventListener("cancel", event => {
    if (!selected) return;
    event.preventDefault();
    back.click();
  });
  document.getElementById("image-library-select").addEventListener("click", () => {
    const path = selected.path;
    dialog.close();
    onSelect(path);
  });
}
