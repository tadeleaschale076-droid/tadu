const apiBase = document.querySelector('meta[name="api-base"]')?.content || "";
const effectiveRoute = (
  new URLSearchParams(window.location.search).get("route") || window.location.pathname
).replace(/\/+$/, "") || "/";
const loginScreen = document.querySelector("#login-screen");
const dashboard = document.querySelector("#dashboard");
const loginForm = document.querySelector("#login-form");
const forgotForm = document.querySelector("#forgot-form");
const resetForm = document.querySelector("#reset-form");
const loginError = document.querySelector("#login-error");
const loginSuccess = document.querySelector("#login-success");
const forgotError = document.querySelector("#forgot-error");
const forgotMessage = document.querySelector("#forgot-message");
const resetError = document.querySelector("#reset-error");
const authHeading = document.querySelector("#auth-heading");
const authDescription = document.querySelector("#auth-description");
const logoutButton = document.querySelector("#logout-button");
const projectList = document.querySelector("#admin-project-list");
const messageList = document.querySelector("#admin-message-list");
const skillCategories = document.querySelector("#skill-categories");
const projectDialog = document.querySelector("#project-editor");
const projectForm = document.querySelector("#project-form");
const toast = document.querySelector("#toast");
let toastTimer;
let skillCategorySequence = 0;

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function showToast(message) {
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 4000);
}

async function api(path, { method = "GET", body } = {}) {
  const options = { method, credentials: "include", headers: { Accept: "application/json" } };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`${apiBase}/api/admin${path}`, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== "/login" && path !== "/session") {
      if (effectiveRoute === "/admin") window.location.replace("/login");
      else showLogin();
    }
    throw new Error(result.error || `Request failed (${response.status}).`);
  }
  return result;
}

function showLogin(message = "", success = false) {
  dashboard.hidden = true;
  loginScreen.hidden = false;
  loginForm.hidden = false;
  forgotForm.hidden = true;
  resetForm.hidden = true;
  logoutButton.hidden = true;
  authHeading.textContent = "Welcome back.";
  authDescription.textContent = "Sign in with the admin username and password configured for this site.";
  loginError.textContent = success ? "" : message;
  loginSuccess.textContent = success ? message : "";
  loginSuccess.hidden = !success || !message;
}

function showForgot() {
  dashboard.hidden = true;
  loginScreen.hidden = false;
  loginForm.hidden = true;
  forgotForm.hidden = false;
  resetForm.hidden = true;
  logoutButton.hidden = true;
  authHeading.textContent = "Reset your password.";
  authDescription.textContent = "We’ll email a one-time reset link to the configured admin email.";
  forgotError.textContent = "";
  forgotMessage.textContent = "";
  forgotMessage.hidden = true;
}

function showReset(message = "") {
  dashboard.hidden = true;
  loginScreen.hidden = false;
  loginForm.hidden = true;
  forgotForm.hidden = true;
  resetForm.hidden = false;
  logoutButton.hidden = true;
  authHeading.textContent = "Choose a new password.";
  authDescription.textContent = "Reset links expire after 30 minutes and can only be used once.";
  resetError.textContent = message;
}

function showDashboard() {
  loginScreen.hidden = true;
  dashboard.hidden = false;
  logoutButton.hidden = false;
}

function addSafeLink(parent, href, label) {
  if (!href) return;
  let url;
  try {
    url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:" && url.protocol !== "mailto:" && url.protocol !== "tel:") return;
  } catch {
    return;
  }
  const link = node("a", "", label);
  link.href = url.href;
  if (url.protocol === "http:" || url.protocol === "https:") {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  parent.append(link);
}

function fieldValue(form, name) {
  return form.elements.namedItem(name).value.trim();
}

async function loadSettings() {
  const settings = await api("/settings");
  const form = document.querySelector("#settings-form");
  [
    "full_name", "title", "phone", "email", "location",
    "github_url", "linkedin_url", "telegram_url", "about_bio"
  ].forEach(name => { form.elements.namedItem(name).value = settings[name] || ""; });
}

async function loadSkills() {
  const result = await api("/skills");
  renderSkillCategories(result.skills);
}

function createSkillCategory(skill = {}) {
  const card = node("article", "skill-category-card");
  const header = node("div", "skill-category-head");
  header.append(node("strong", "", "Skill category"));
  const remove = node("button", "button button-small button-danger", "Remove");
  remove.type = "button";
  remove.addEventListener("click", () => {
    card.remove();
    if (!skillCategories.querySelector(".skill-category-card")) {
      skillCategories.append(node("p", "skill-empty", "No skill categories yet."));
    }
  });
  header.append(remove);
  card.append(header);

  const fields = node("div", "skill-category-fields");
  const values = [
    { name: "category", label: "Category", value: skill.category || "", tag: "input" },
    { name: "description", label: "Description", value: skill.description || "", tag: "textarea" },
    { name: "items", label: "Skills (one per line)", value: Array.isArray(skill.items) ? skill.items.join("\n") : "", tag: "textarea" }
  ];
  values.forEach(({ name, label, value, tag }) => {
    const field = node("div", `field${name === "items" ? " skill-items-field" : ""}`);
    const id = `skill-${name}-${skillCategorySequence++}`;
    const labelNode = node("label", "", label);
    labelNode.htmlFor = id;
    const input = node(tag);
    input.id = id;
    input.name = name;
    input.value = value;
    if (name === "category") {
      input.maxLength = 100;
      input.required = true;
    } else if (name === "description") {
      input.maxLength = 500;
    } else {
      input.rows = 4;
      input.placeholder = "JavaScript\nReact";
    }
    field.append(labelNode, input);
    fields.append(field);
  });
  const itemsInput = fields.querySelector('[name="items"]');
  const addRow = node("div", "skill-add-row");
  const newSkillInput = node("input");
  newSkillInput.id = `skill-new-item-${skillCategorySequence++}`;
  newSkillInput.maxLength = 300;
  newSkillInput.placeholder = "Enter a skill";
  newSkillInput.setAttribute("aria-label", "New skill");
  const addSkillButton = node("button", "button button-small", "+ Add skill");
  addSkillButton.type = "button";
  const addSkill = () => {
    const item = newSkillInput.value.trim();
    if (!item) {
      newSkillInput.focus();
      return;
    }
    const items = itemsInput.value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    if (items.length >= 50) {
      document.querySelector("#skills-error").textContent = "A skill category can have up to 50 items.";
      return;
    }
    if (!items.some(value => value.toLowerCase() === item.toLowerCase())) {
      itemsInput.value = [...items, item].join("\n");
    }
    newSkillInput.value = "";
    newSkillInput.focus();
  };
  addSkillButton.addEventListener("click", addSkill);
  newSkillInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      addSkill();
    }
  });
  addRow.append(newSkillInput, addSkillButton);
  card.append(fields, addRow);
  return card;
}

function renderSkillCategories(skills) {
  skillCategories.replaceChildren();
  if (!Array.isArray(skills) || !skills.length) {
    skillCategories.append(node("p", "skill-empty", "No skill categories yet."));
    return;
  }
  skills.forEach(skill => skillCategories.append(createSkillCategory(skill)));
}

function collectSkillCategories() {
  return Array.from(skillCategories.querySelectorAll(".skill-category-card"), card => ({
    category: card.querySelector('[name="category"]').value.trim(),
    description: card.querySelector('[name="description"]').value.trim(),
    items: card.querySelector('[name="items"]').value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  }));
}

function addSkillCategory() {
  if (skillCategories.querySelectorAll(".skill-category-card").length >= 30) {
    document.querySelector("#skills-error").textContent = "A maximum of 30 skill categories can be added.";
    return;
  }
  skillCategories.querySelector(".skill-empty")?.remove();
  const card = createSkillCategory();
  skillCategories.append(card);
  card.querySelector('[name="category"]').focus();
}

async function loadProjects() {
  const projects = await api("/projects");
  projectList.replaceChildren();
  if (!projects.length) {
    projectList.append(node("p", "", "No projects yet. Add one to feature it on your portfolio."));
    return;
  }
  projects.forEach(project => {
    const row = node("article", "project-row");
    const details = node("div");
    details.append(node("h3", "", project.title));
    details.append(node("p", "", project.organization || project.description));
    const meta = node("div", "row-meta");
    meta.append(
      node("span", "", `Order ${project.display_order}`),
      node("span", `badge ${project.is_published ? "published" : ""}`, project.is_published ? "Published" : "Draft"),
      node("span", "", `${(project.features || []).length} features`)
    );
    details.append(meta);

    const actions = node("div", "row-actions");
    const edit = node("button", "button button-small", "Edit");
    edit.type = "button";
    edit.addEventListener("click", () => openProjectEditor(project));
    const toggle = node("button", "button button-small", project.is_published ? "Unpublish" : "Publish");
    toggle.type = "button";
    toggle.addEventListener("click", async () => {
      try {
        await api(`/projects/${project.id}`, {
          method: "PUT",
          body: { ...project, is_published: !project.is_published }
        });
        await loadProjects();
        showToast(project.is_published ? "Project unpublished." : "Project published.");
      } catch (error) {
        showToast(error.message);
      }
    });
    const remove = node("button", "button button-small button-danger", "Delete");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      if (!window.confirm(`Delete “${project.title}”? This cannot be undone.`)) return;
      try {
        await api(`/projects/${project.id}`, { method: "DELETE" });
        await loadProjects();
        showToast("Project deleted.");
      } catch (error) {
        showToast(error.message);
      }
    });
    actions.append(edit, toggle, remove);
    row.append(details, actions);
    projectList.append(row);
  });
}

function renderMessages(messages) {
  messageList.replaceChildren();
  if (!messages.length) {
    messageList.append(node("p", "", "No visitor messages yet."));
    return;
  }
  messages.forEach(message => {
    const row = node("article", "message-row");
    const heading = node("div", "message-head");
    const identity = node("div");
    identity.append(node("h3", "", message.name));
    const meta = node("div", "row-meta");
    meta.append(
      node("span", "", new Date(message.created_at).toLocaleString()),
      node("span", "badge", message.is_read ? "Read" : "Unread")
    );
    identity.append(meta);
    const actions = node("div", "message-actions");
    const mark = node("button", "button button-small", message.is_read ? "Mark unread" : "Mark read");
    mark.type = "button";
    mark.addEventListener("click", async () => {
      try {
        await api(`/contacts/${message.id}`, { method: "PATCH", body: { is_read: !message.is_read } });
        await loadMessages();
      } catch (error) {
        showToast(error.message);
      }
    });
    const remove = node("button", "button button-small button-danger", "Delete");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      if (!window.confirm("Delete this visitor message?")) return;
      try {
        await api(`/contacts/${message.id}`, { method: "DELETE" });
        await loadMessages();
        showToast("Message deleted.");
      } catch (error) {
        showToast(error.message);
      }
    });
    actions.append(mark, remove);
    heading.append(identity, actions);

    const contacts = node("div", "row-meta");
    addSafeLink(contacts, `mailto:${message.email}`, message.email);
    if (message.phone) addSafeLink(contacts, `tel:${message.phone.replace(/[^\d+]/g, "")}`, message.phone);
    row.append(heading, contacts, node("div", "message-content", message.message));
    messageList.append(row);
  });
}

async function loadMessages() {
  renderMessages(await api("/contacts"));
}

async function loadDashboardData() {
  try {
    await Promise.all([loadSettings(), loadSkills(), loadProjects(), loadMessages()]);
  } catch (error) {
    showToast(error.message);
  }
}

function openProjectEditor(project = null) {
  projectForm.reset();
  projectForm.elements.namedItem("id").value = project?.id || "";
  document.querySelector("#project-editor-title").textContent = project ? "Edit project" : "Add project";
  document.querySelector("#project-error").textContent = "";
  projectForm.elements.namedItem("display_order").value = project?.display_order ?? projectList.children.length + 1;
  projectForm.elements.namedItem("is_published").checked = project ? project.is_published : true;
  [
    "title", "organization", "description", "image_url", "live_url", "github_url"
  ].forEach(name => { projectForm.elements.namedItem(name).value = project?.[name] || ""; });
  projectForm.elements.namedItem("tech_stack").value = (project?.tech_stack || []).join("\n");
  projectForm.elements.namedItem("features").value = (project?.features || []).join("\n");
  projectDialog.showModal();
}

document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach(item => item.classList.toggle("active", item === tab));
  document.querySelectorAll("#dashboard > .panel").forEach(panel => {
    panel.hidden = panel.id !== tab.dataset.tab;
  });
  if (tab.dataset.tab === "messages-panel") loadMessages().catch(error => showToast(error.message));
}));

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  loginError.textContent = "";
  const form = new FormData(loginForm);
  try {
    await api("/login", {
      method: "POST",
      body: { username: form.get("username"), password: form.get("password") }
    });
    window.location.assign("/admin");
  } catch (error) {
    loginError.textContent = error.message;
  }
});

document.querySelector("#forgot-password-link").addEventListener("click", () => {
  window.location.assign("/forgot-password");
});

document.querySelector("#back-to-login").addEventListener("click", () => {
  window.location.assign("/login");
});

document.querySelector("#reset-back-to-login").addEventListener("click", () => {
  window.location.assign("/login");
});

forgotForm.addEventListener("submit", async event => {
  event.preventDefault();
  forgotError.textContent = "";
  forgotMessage.textContent = "";
  forgotMessage.hidden = true;
  const form = new FormData(forgotForm);
  try {
    const result = await api("/forgot-password", {
      method: "POST",
      body: { email: form.get("email") }
    });
    forgotMessage.textContent = result.message;
    forgotMessage.hidden = false;
    forgotForm.reset();
  } catch (error) {
    forgotError.textContent = error.message;
  }
});

resetForm.addEventListener("submit", async event => {
  event.preventDefault();
  resetError.textContent = "";
  const form = new FormData(resetForm);
  const password = form.get("password");
  if (password !== form.get("confirm_password")) {
    resetError.textContent = "The passwords do not match.";
    return;
  }
  try {
    const result = await api("/reset-password", {
      method: "POST",
      body: {
        token: new URLSearchParams(window.location.search).get("token"),
        password
      }
    });
    window.history.replaceState({}, "", "/login");
    loginForm.reset();
    showLogin(result.message, true);
  } catch (error) {
    resetError.textContent = error.message;
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await api("/logout", { method: "POST", body: {} });
    window.location.assign("/login");
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector("#settings-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const errorNode = document.querySelector("#settings-error");
  errorNode.textContent = "";
  try {
    await api("/settings", {
      method: "PUT",
      body: {
        full_name: fieldValue(form, "full_name"),
        title: fieldValue(form, "title"),
        phone: fieldValue(form, "phone"),
        email: fieldValue(form, "email"),
        location: fieldValue(form, "location"),
        github_url: fieldValue(form, "github_url"),
        linkedin_url: fieldValue(form, "linkedin_url"),
        telegram_url: fieldValue(form, "telegram_url"),
        about_bio: fieldValue(form, "about_bio")
      }
    });
    showToast("Site settings saved.");
  } catch (error) {
    errorNode.textContent = error.message;
  }
});

document.querySelector("#skills-form").addEventListener("submit", async event => {
  event.preventDefault();
  const errorNode = document.querySelector("#skills-error");
  errorNode.textContent = "";
  try {
    const result = await api("/skills", {
      method: "PUT",
      body: { skills: collectSkillCategories() }
    });
    renderSkillCategories(result.skills);
    showToast("Skills saved.");
  } catch (error) {
    errorNode.textContent = error.message;
  }
});

document.querySelector("#add-skill-category").addEventListener("click", () => {
  document.querySelector("#skills-error").textContent = "";
  addSkillCategory();
});
document.querySelector("#add-project").addEventListener("click", () => openProjectEditor());
document.querySelector("#close-project-editor").addEventListener("click", () => projectDialog.close());
document.querySelector("#cancel-project").addEventListener("click", () => projectDialog.close());
projectDialog.addEventListener("click", event => {
  if (event.target === projectDialog) projectDialog.close();
});

projectForm.addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const errorNode = document.querySelector("#project-error");
  errorNode.textContent = "";
  const id = form.elements.namedItem("id").value;
  const lines = name => form.elements.namedItem(name).value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  const body = {
    title: fieldValue(form, "title"),
    organization: fieldValue(form, "organization"),
    description: fieldValue(form, "description"),
    image_url: fieldValue(form, "image_url"),
    tech_stack: lines("tech_stack"),
    features: lines("features"),
    live_url: fieldValue(form, "live_url"),
    github_url: fieldValue(form, "github_url"),
    display_order: Number(form.elements.namedItem("display_order").value),
    is_published: form.elements.namedItem("is_published").checked
  };
  try {
    await api(id ? `/projects/${id}` : "/projects", { method: id ? "PUT" : "POST", body });
    projectDialog.close();
    await loadProjects();
    showToast(id ? "Project updated." : "Project added.");
  } catch (error) {
    errorNode.textContent = error.message;
  }
});

document.querySelector("#refresh-messages").addEventListener("click", () => {
  loadMessages().catch(error => showToast(error.message));
});

async function initialize() {
  if (effectiveRoute === "/forgot-password") {
    showForgot();
    return;
  }
  if (effectiveRoute === "/reset-password") {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      showReset("Reset token is missing. Request a new reset link.");
      return;
    }
    showReset();
    return;
  }

  try {
    const session = await api("/session");
    if (session.authenticated) {
      if (effectiveRoute === "/login") {
        window.location.replace("/admin");
        return;
      }
      showDashboard();
      await loadDashboardData();
      return;
    }
    if (effectiveRoute === "/admin") {
      window.location.replace("/login");
      return;
    }
    showLogin();
  } catch (error) {
    showLogin(error.message);
  }
}

initialize();
