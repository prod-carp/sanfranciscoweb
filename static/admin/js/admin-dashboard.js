import { apiFetch } from "./backend.js";

import {
  initializeApp
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";

import {
  getUserRole,
  canManagePosters,
  getRoleName
} from "./permissions.js";


// ==========================================================
// FIREBASE
// ==========================================================

const firebaseConfig = {
  apiKey: "AIzaSyDjdSGRbYmQhAFNEuvl99dIqwd_MiWJ7UU",
  authDomain: "sanfranciscoyclara-d34c2.firebaseapp.com",
  projectId: "sanfranciscoyclara-d34c2",
  storageBucket: "sanfranciscoyclara-d34c2.firebasestorage.app",
  messagingSenderId: "752378732662",
  appId: "1:752378732662:web:7399bfb7aab75f6b2e7f57",
  measurementId: "G-JLZCDHMBVT"
};


const app = initializeApp(firebaseConfig);

const auth = getAuth(app);


// ==========================================================
// ELEMENTOS DEL DOM
// ==========================================================

const dashboardPage = document.getElementById("dashboard-page");
const openPosters = document.getElementById("open-posters");
let deactivatePosters = () => {};
const userEmailElement = document.getElementById("user-email");
const userRoleElement = document.getElementById("user-role");
const logoutButton = document.getElementById("logout-button");
const articlesList = document.getElementById("articles-list");
const dashboardTitle = document.getElementById("dashboard-title");
const articlesHeading = document.getElementById("articles-heading");
const createArticleLink = document.getElementById("create-article");

const submissionStatuses = new Map([
  ["pending", { label: "Pendiente de revisión", tone: "amber" }],
  ["publishing", { label: "Preparando la publicación", tone: "amber" }],
  ["approved", { label: "Aprobado, pendiente de publicación", tone: "green" }],
  ["published", { label: "Publicación confirmada", tone: "green" }],
  ["rejected", { label: "Devuelto para corregir", tone: "red" }]
]);
const unknownSubmissionStatus = { label: "Estado no disponible", tone: "amber" };


// ==========================================================
// FORMATO DE FECHA
// ==========================================================

function formatDate(value) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("es-ES", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}


// ==========================================================
// ESCAPAR HTML
// ==========================================================

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}

function escapeAttribute(text) {
  return escapeHtml(text).replaceAll('"', "&quot;");
}


// ==========================================================
// CARGAR ARTÍCULOS
// ==========================================================

async function loadArticles(user, own = false) {
  articlesList.innerHTML = `
    <div class="empty-message">
      Cargando artículos...
    </div>
  `;

  try {
    const idToken = await user.getIdToken(true);

    const response = await apiFetch(
      own ? "/api/articles/mine" : "/api/admin/articles",
      {
        method: "GET",
        cache: "no-store",
        headers: {
          "Authorization": `Bearer ${idToken}`
        }
      }
    );

    let result;

    try {
      result = await response.json();
    } catch {
      throw new Error(
        "El servidor devolvió una respuesta no válida."
      );
    }

    if (!response.ok || !result.success) {
      throw new Error(
        result.error ||
        "No se han podido cargar los artículos."
      );
    }

    if (auth.currentUser?.uid !== user.uid) return;
    const articles = result.articles || [];
    if (own) {
      renderOwnSubmissions(articles);
    } else {
      renderArticles(articles);
    }

  } catch (error) {
    console.error("Error cargando artículos:", error);

    if (auth.currentUser?.uid !== user.uid) return;
    articlesList.innerHTML = `
      <div class="error-message">
        ${escapeHtml(error.message)}
      </div>
    `;
  }
}


// ==========================================================
// MOSTRAR ARTÍCULOS
// ==========================================================

function renderOwnSubmissions(articles) {
  if (!articles.length) {
    articlesList.innerHTML = '<div class="empty-message">Todavía no has enviado ningún artículo.</div>';
    return;
  }

  articlesList.innerHTML = articles.map(article => {
    const status = submissionStatuses.get(article.status) ?? unknownSubmissionStatus;
    const published = article.published_at
      ? `<div class="article-meta">Confirmado el ${escapeHtml(formatDate(article.published_at))}</div>`
      : "";
    const correction = article.status === "rejected" ? `
      ${article.rejection_reason
        ? `<p class="article-meta correction-reason"><strong>Motivo de la devolución</strong><br>${escapeHtml(article.rejection_reason)}</p>`
        : ""}
      <div class="article-actions">
        <a class="review-button" href="/admin/editor/?corregir=${encodeURIComponent(article.id)}">Editar artículo</a>
      </div>
    ` : "";

    return `
      <article class="article-card">
        <h3 class="article-title">${escapeHtml(article.title)}</h3>
        <div class="article-meta">Enviado el ${escapeHtml(formatDate(article.submitted_at))}</div>
        ${published}
        <span class="article-status submission-status" data-tone="${status.tone}">${status.label}</span>
        ${correction}
      </article>
    `;
  }).join("");
}

function renderArticles(articles) {
  if (!articles.length) {
    articlesList.innerHTML = `
      <div class="empty-message">
        No hay artículos pendientes de revisión.
      </div>
    `;
    return;
  }

  articlesList.innerHTML = articles.map(article => {
    let categories = "";

    try {
      const parsed = JSON.parse(
        article.categories || "[]"
      );

      categories = Array.isArray(parsed)
        ? parsed.join(", ")
        : String(parsed);

    } catch {
      categories = article.categories || "";
    }

    const highlighted =
      Number(article.highlight) === 1
        ? " · ⭐ Destacada"
        : "";

    return `
      <article class="article-card">

        <h3 class="article-title">
          ${escapeHtml(article.title)}
        </h3>

        <div class="article-meta">
          <strong>Categoría:</strong>
          ${escapeHtml(categories)}
          ${highlighted}

          <br>

          <strong>Autor:</strong>
          ${escapeHtml(article.author_email)}

          <br>

          <strong>Enviado:</strong>
          ${escapeHtml(formatDate(article.submitted_at))}
        </div>

        <span class="article-status">
          🟠 Pendiente
        </span>
        ${article.id.startsWith("poster-") ? "<p>Generado desde cartel mediante IA</p>" : ""}

        <div class="article-actions">

          <button
            class="review-button"
            data-id="${escapeAttribute(article.id)}"
            type="button"
          >
            Revisar
          </button>

          <button
            class="delete-button"
            data-id="${escapeAttribute(article.id)}"
            data-title="${escapeAttribute(article.title)}"
            data-revision="${escapeAttribute(article.updated_at)}"
            type="button"
          >
            Eliminar
          </button>

        </div>

      </article>
    `;
  }).join("");


  // --------------------------------------------------------
  // BOTÓN REVISAR
  // --------------------------------------------------------

  articlesList.querySelectorAll(".review-button").forEach(button => {
    button.addEventListener("click", () => {
      const id = button.dataset.id;

      window.location.href =
        "/admin/editor/review/?id=" +
        encodeURIComponent(id);
    });
  });


  // --------------------------------------------------------
  // BOTÓN ELIMINAR
  // --------------------------------------------------------

  articlesList.querySelectorAll(".delete-button").forEach(button => {
    button.addEventListener("click", async () => {
      const id = button.dataset.id;
      const title = button.dataset.title || "este artículo";

      const confirmed = confirm(
        `¿Seguro que quieres eliminar «${title}»?\n\n` +
        "Se borrará el registro de D1 y, si existe, su imagen temporal " +
        "de R2. Esta acción no se puede deshacer."
      );

      if (!confirmed) {
        return;
      }

      const originalText = button.textContent;

      button.disabled = true;
      button.textContent = "Eliminando…";

      try {
        const currentUser = auth.currentUser;

        if (!currentUser) {
          throw new Error(
            "La sesión ha caducado. Vuelve a iniciar sesión."
          );
        }

        const idToken = await currentUser.getIdToken(true);

        const response = await apiFetch(
          "/api/admin/articles/" +
          encodeURIComponent(id),
          {
            method: "DELETE",
            headers: {
              "Authorization": `Bearer ${idToken}`,
              ...(button.dataset.revision ? { "X-Article-Revision": button.dataset.revision } : {})
            }
          }
        );

        let result;

        try {
          result = await response.json();
        } catch {
          throw new Error(
            "El servidor devolvió una respuesta no válida."
          );
        }

        if (!response.ok || !result.success) {
          throw new Error(
            result.error ||
            "No se ha podido eliminar el artículo."
          );
        }

        alert(
          "Artículo eliminado correctamente de D1 y, si existe, su imagen temporal de R2."
        );

        // Recargar la lista tras el borrado.
        if (auth.currentUser) {
          await loadArticles(auth.currentUser);
        }

      } catch (error) {
        console.error("Error eliminando artículo:", error);

        alert(
          error.message ||
          "Ha ocurrido un error al eliminar el artículo."
        );

        button.disabled = false;
        button.textContent = originalText;
      }
    });
  });
}


// ==========================================================
// AUTENTICACIÓN Y CONTROL DE ACCESO
// ==========================================================

onAuthStateChanged(auth, async user => {
  deactivatePosters();
  openPosters.hidden = true;
  document.getElementById("poster-panel").hidden = true;
  openPosters.setAttribute("aria-expanded", "false");
  if (!user) {
    dashboardPage.style.display = "none";
    articlesList.replaceChildren();
    window.location.replace("/admin/login/");
    return;
  }

  const email = (user.email || "")
    .trim()
    .toLowerCase();

  const role = getUserRole(email);
  const own = role === "group";

  dashboardTitle.textContent = own ? "Panel del colaborador" : "Panel de administración";
  articlesHeading.textContent = own ? "Mis artículos enviados" : "Artículos pendientes de revisión";
  createArticleLink.textContent = own ? "Crear artículo" : "✏️ Escribir artículo";
  userEmailElement.textContent = email;
  userRoleElement.textContent = getRoleName(role);
  dashboardPage.style.display = "block";

  if (canManagePosters(user)) {
    import("./posters.js").then(({ activatePosters }) => {
      if (auth.currentUser === user) {
        deactivatePosters = activatePosters(user, () => loadArticles(user));
        openPosters.hidden = false;
      }
    }).catch(error => console.error("No se pudo cargar el módulo de carteles:", error.message));
  }

  await loadArticles(user, own);
});


// ==========================================================
// CERRAR SESIÓN
// ==========================================================

logoutButton.addEventListener("click", async () => {
  try {
    await signOut(auth);

    window.location.href = "/admin/login/";

  } catch (error) {
    console.error("Error cerrando sesión:", error);

    alert("No se ha podido cerrar la sesión.");
  }
});
