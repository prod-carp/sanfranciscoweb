import { posterRequest } from "../../js/posters.js";

const labels = {
  event_name: "Actividad", category: "Categoría", description: "Descripción", event_date: "Fecha del evento",
  event_time: "Hora", location: "Lugar", organizer: "Organiza", contact: "Contacto", registration: "Inscripción",
  price: "Precio", visible_text: "Texto visible", religious_context: "Contexto religioso",
  uncertain_fields: "Campos dudosos", warnings: "Advertencias de interpretación",
  editorial_warnings: "Advertencias editoriales"
};
const running = new Set(["queued", "analyzing", "writing"]);

export function showPosterReview(user, poster, revision) {
  const find = id => document.getElementById(id);
  const section = find("poster-review");
  const status = find("poster-review-status");
  const details = find("poster-extracted");
  const form = find("regenerate-poster");
  const submit = form.querySelector("button");
  const path = "/" + poster.id;
  const date = poster.generatedAt && new Intl.DateTimeFormat("es-ES", {
    dateStyle: "long", timeStyle: "short", timeZone: "Europe/Madrid"
  }).format(new Date(poster.generatedAt));
  section.hidden = false;
  find("poster-review-source").textContent = [poster.filename, date].filter(Boolean).join(" · ");
  form.hidden = !poster.optimizedAvailable;
  form.elements.instructions.value = poster.instructions;
  details.replaceChildren();
  for (const [key, value] of Object.entries({ ...poster.extracted, editorial_warnings: poster.warnings })) {
    if (!labels[key]) continue;
    const term = document.createElement("dt");
    const field = document.createElement("dd");
    term.textContent = labels[key];
    field.textContent = (Array.isArray(value) ? value.join(", ") : value) || "Sin datos";
    details.append(term, field);
  }
  for (const [variant, available] of [["original", poster.originalAvailable], ["optimized", poster.optimizedAvailable]]) {
    const figure = find("poster-" + variant);
    figure.hidden = true;
    if (!available) continue;
    posterRequest(user, path + "/" + variant, { asImage: true }).then(blob => {
      const url = URL.createObjectURL(blob);
      figure.querySelector("img").src = url;
      figure.querySelector("a").href = url;
      figure.hidden = false;
      window.addEventListener("pagehide", event => {
        if (!event.persisted) URL.revokeObjectURL(url);
      }, { once: true });
    }).catch(error => {
      status.textContent = error.message;
    });
  }

  let interval;
  function showState(current) {
    const active = running.has(current.generation);
    submit.disabled = active;
    status.textContent = active ? "Regeneración en curso. Los cambios se guardarán cuando termine." : current.generationError || "";
    if (current.generatedAt !== poster.generatedAt && current.generation === "completed") {
      clearInterval(interval);
      status.replaceChildren("Se ha actualizado el borrador. ");
      submit.disabled = true;
      const reload = document.createElement("button");
      reload.type = "button";
      reload.textContent = "Abrir borrador actualizado";
      reload.onclick = () => window.location.reload();
      status.append(reload);
    } else if (!active) {
      clearInterval(interval);
    }
  }
  function watch() {
    clearInterval(interval);
    interval = setInterval(async () => {
      try {
        const result = await posterRequest(user, path);
        showState(result.poster);
      } catch (error) {
        status.textContent = error.message;
      }
    }, 15_000);
  }
  showState(poster);
  if (running.has(poster.generation)) watch();
  form.onsubmit = async event => {
    event.preventDefault();
    if (!window.confirm("¿Regenerar el título, la descripción, el texto, las etiquetas y el texto alternativo de este borrador?")) return;
    submit.disabled = true;
    try {
      const result = await posterRequest(user, path + "/generate", {
        method: "POST", data: { revision, instructions: form.elements.instructions.value }
      });
      showState(result.poster);
      watch();
    } catch (error) {
      status.textContent = error.message;
      submit.disabled = false;
    }
  };
}
