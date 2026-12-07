document.addEventListener("DOMContentLoaded", () => {
  if (localStorage.getItem("loanRole") !== "admin") return;

  const modules = [
    ["dashboard", "Dashboard", ["view"]],
    ["rd", "RD Loan", ["view", "create", "collect", "edit", "delete", "close", "reopen"]],
    ["group", "Group Loan", ["view", "create", "collect", "edit", "delete", "close", "reopen"]],
    ["gold", "Gold Loan", ["view", "create", "collect", "edit", "delete"]],
    ["personal", "Personal Loan", ["view", "create", "collect", "edit", "delete"]],
    ["indusind", "IndusInd Account", ["view", "create", "edit", "delete"]],
    ["reports", "Reports", ["view", "edit", "delete"]],
    ["settings", "Settings", ["view", "manage"]]
  ];
  const actions = [["view", "View"], ["create", "Entry"], ["collect", "Collect"], ["edit", "Edit"], ["delete", "Delete"], ["close", "Close"], ["reopen", "Re-open"], ["manage", "Manage"]];
  const container = document.createElement("section");
  container.className = "settings-card user-management-card";
  container.innerHTML = `
    <div class="card-header"><h3><i class="fa-solid fa-user-shield"></i> User access</h3><span class="info-text">Create staff accounts and choose which loan areas and actions they can use.</span></div>
    <form id="managed-user-form" class="managed-user-form">
      <p id="managed-user-editing-label" class="managed-user-editing-label" hidden></p>
      <label>Username<input id="managed-username" autocomplete="off" required minlength="3" maxlength="40" pattern="[A-Za-z0-9._\\-]+" placeholder="e.g. collector1"></label>
      <label id="managed-password-label">Password<div class="managed-password-input"><input id="managed-password" type="password" autocomplete="new-password" required minlength="8" placeholder="At least 8 characters"><button type="button" id="managed-password-toggle" aria-label="Show password">Show</button></div></label>
      <label>Recovery email (optional)<input id="managed-email" type="email" autocomplete="email" placeholder="staff@example.com"></label>
      <div class="managed-profile-field"><label for="managed-profile-image">Staff profile photo (optional)</label><div class="managed-profile-row"><span class="managed-user-avatar managed-profile-preview"><i class="fa-solid fa-circle-user" aria-hidden="true"></i><img id="managed-profile-preview-image" alt="Staff profile photo" hidden></span><div class="managed-profile-file"><input id="managed-profile-image" type="file" accept="image/png,image/jpeg,image/webp,image/gif"><small>PNG, JPG, WEBP, or GIF. Maximum 1 MB.</small><label class="managed-remove-photo-row" hidden><input id="managed-remove-profile-image" type="checkbox"> Remove current photo</label></div></div></div>
      <div class="permission-table-wrap"><table class="permission-table"><thead><tr><th>Loan / area</th>${actions.map(([, label]) => `<th>${label}</th>`).join("")}</tr></thead><tbody>${modules.map(([key, label, enabled]) => `<tr><th>${label}</th>${actions.map(([action]) => `<td>${enabled.includes(action) ? `<label class="permission-check"><input type="checkbox" data-module="${key}" data-action="${action}" aria-label="${label} ${action}"><span></span></label>` : "—"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      <div class="managed-user-actions"><button class="btn-save" type="submit" id="managed-user-submit">Create user</button><button class="btn-save managed-cancel" type="button" id="managed-user-cancel" hidden>Cancel edit</button></div>
      <p id="managed-user-message" role="status" aria-live="polite"></p>
    </form>
    <div class="managed-user-list"><h4>Existing users</h4><div class="managed-user-list-body">Loading…</div></div>`;
  document.querySelector(".settings-container")?.appendChild(container);

  const form = container.querySelector("#managed-user-form");
  const message = container.querySelector("#managed-user-message");
  const list = container.querySelector(".managed-user-list-body");
  const username = container.querySelector("#managed-username");
  const password = container.querySelector("#managed-password");
  const passwordLabel = container.querySelector("#managed-password-label");
  const passwordToggle = container.querySelector("#managed-password-toggle");
  const profilePhotoInput = container.querySelector("#managed-profile-image");
  const profilePreview = container.querySelector("#managed-profile-preview-image");
  const removeProfileImage = container.querySelector("#managed-remove-profile-image");
  const removeProfileRow = container.querySelector(".managed-remove-photo-row");
  const email = container.querySelector("#managed-email");
  const submit = container.querySelector("#managed-user-submit");
  const cancel = container.querySelector("#managed-user-cancel");
  const editingLabel = container.querySelector("#managed-user-editing-label");
  let editingUsername = "";
  const showManagedPhoto = url => {
    if (!url) {
      profilePreview.hidden = true;
      profilePreview.removeAttribute("src");
      return;
    }
    profilePreview.hidden = false;
    profilePreview.addEventListener("appimagesourceerror", () => { profilePreview.hidden = true; }, { once: true });
    setImageSourceWithFallback(profilePreview, url);
  };
  profilePhotoInput.addEventListener("change", () => {
    const file = profilePhotoInput.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type) || file.size > 1024 * 1024) {
      profilePhotoInput.value = "";
      showToast("Choose a PNG, JPG, WEBP, or GIF image up to 1 MB.", "warning");
      return;
    }
    showManagedPhoto(URL.createObjectURL(file));
    removeProfileImage.checked = false;
  });
  passwordToggle.addEventListener("click", () => {
    const reveal = password.type === "password";
    password.type = reveal ? "text" : "password";
    passwordToggle.textContent = reveal ? "Hide" : "Show";
    passwordToggle.setAttribute("aria-label", `${reveal ? "Hide" : "Show"} password`);
  });
  const setSubmitFeedback = (text, state, restoreLabel) => {
    submit.textContent = text;
    submit.classList.remove("is-success", "is-error", "is-loading");
    if (state) submit.classList.add(`is-${state}`);
    message.textContent = text;
    if (state !== "loading") window.setTimeout(function restoreSubmitLabel() {
      if (submit.textContent !== text) return;
      if (submit.disabled) { window.setTimeout(restoreSubmitLabel, 200); return; }
      submit.textContent = restoreLabel;
      submit.classList.remove("is-success", "is-error");
    }, state === "success" ? 2200 : 4500);
  };
  const escape = value => String(value || "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const readPermissions = () => {
    const permissions = {};
    modules.forEach(([key]) => { permissions[key] = []; });
    container.querySelectorAll("input[data-module]:checked").forEach(input => permissions[input.dataset.module].push(input.dataset.action));
    return permissions;
  };
  const setPermissions = permissions => {
    container.querySelectorAll("input[data-module]").forEach(input => {
      input.checked = Boolean(permissions?.[input.dataset.module]?.includes(input.dataset.action));
    });
  };
  const request = async payload => {
    const response = await postAppData(payload);
    const result = await response.json();
    if (!response.ok || result.status !== "success") throw new Error(result.message || "Could not complete user management request.");
    return result;
  };
  const resetForm = () => {
    editingUsername = "";
    form.reset();
    username.disabled = false;
    password.required = true;
    password.type = "password";
    passwordToggle.textContent = "Show";
    passwordToggle.setAttribute("aria-label", "Show password");
    password.placeholder = "At least 8 characters";
    passwordLabel.firstChild.textContent = "Password";
    profilePhotoInput.value = "";
    removeProfileImage.checked = false;
    removeProfileRow.hidden = true;
    showManagedPhoto("");
    submit.textContent = "Create user";
    cancel.hidden = true;
    editingLabel.hidden = true;
    editingLabel.textContent = "";
  };
  const renderUsers = users => {
    if (!users.length) { list.textContent = "No user accounts found."; return; }
    const table = document.createElement("table");
    table.className = "managed-users-table";
    table.innerHTML = `<thead><tr><th>User</th><th>Status</th><th>Permissions</th><th>Actions</th></tr></thead><tbody>${users.map(user => {
      const grants = Object.entries(user.permissions || {}).flatMap(([module, values]) => values.map(action => `${module}: ${action}`));
      const summary = user.role === "admin" ? "Full access · Administrator" : (grants.length ? grants.join(", ") : "No access assigned");
      return `<tr data-user="${escape(user.username)}"><td><div class="managed-user-cell"><span class="managed-user-avatar"><i class="fa-solid fa-circle-user" aria-hidden="true"></i><img alt="" hidden></span><span class="managed-user-name"><strong>${escape(user.username)}</strong><small>${escape(user.recoveryEmail || "")}</small></span></div></td><td><span class="managed-user-status ${user.role === "admin" ? "is-admin" : user.active ? "is-active" : "is-disabled"}">${user.role === "admin" ? "Administrator" : user.active ? "Active" : "Disabled"}</span></td><td class="managed-permission-summary">${escape(summary)}</td><td class="managed-user-row-actions">${user.role === "admin" ? `<span class="managed-protected">Protected</span>` : `<button type="button" class="managed-edit-button" data-edit-user>Edit</button><button type="button" class="managed-toggle-button ${user.active ? "is-disable" : "is-enable"}" data-toggle-user data-active="${user.active}">${user.active ? "Disable" : "Enable"}</button>`}</td></tr>`;
    }).join("")}</tbody>`;
    list.replaceChildren(table);
    table.querySelectorAll("tr[data-user]").forEach(row => {
      const user = users.find(item => item.username === row.dataset.user);
      const avatar = row.querySelector(".managed-user-avatar");
      const avatarImage = avatar?.querySelector("img");
      if (user.profileImageUrl && avatarImage) {
        avatarImage.hidden = false;
        avatarImage.addEventListener("appimagesourceerror", () => { avatarImage.hidden = true; }, { once: true });
        setImageSourceWithFallback(avatarImage, user.profileImageUrl);
      }
      row.querySelector("[data-edit-user]")?.addEventListener("click", () => {
        editingUsername = user.username;
        editingLabel.textContent = `Editing staff account: ${user.username}`;
        editingLabel.hidden = false;
        username.value = user.username;
        username.disabled = true;
        email.value = user.recoveryEmail || "";
        showManagedPhoto(user.profileImageUrl || "");
        removeProfileRow.hidden = !user.profileImageUrl;
        password.value = "";
        password.required = false;
        passwordLabel.firstChild.textContent = "New password (optional)";
        password.placeholder = "Leave blank to keep current password";
        setPermissions(user.permissions);
        submit.textContent = "Save changes";
        cancel.hidden = false;
        message.textContent = `Editing ${user.username}: update permissions, recovery email, or password.`;
        form.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      row.querySelector("[data-toggle-user]")?.addEventListener("click", async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await request({ action: "admin_toggle_user", targetUsername: user.username, active: button.dataset.active !== "true" });
          await loadUsers();
        } catch (error) { message.textContent = error.message; button.disabled = false; }
      });
    });
  };
  async function loadUsers() {
    list.textContent = "Loading users…";
    try { renderUsers((await request({ action: "admin_list_users" })).users || []); }
    catch (error) { list.textContent = error.message; }
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const restoreLabel = editingUsername ? "Save changes" : "Create user";
    const successLabel = editingUsername ? "User updated" : "User created";
    submit.disabled = true;
    setSubmitFeedback("Saving...", "loading", restoreLabel);
    try {
      const permissions = readPermissions();
      if (!Object.values(permissions).some(values => values.length)) throw new Error("Select at least one permission. Disable the account if you need to remove all access.");
      if (editingUsername) {
        const payload = { action: "admin_update_user", targetUsername: editingUsername, recoveryEmail: email.value.trim(), permissions, password: password.value, removeProfileImage: removeProfileImage.checked };
        const photo = profilePhotoInput.files?.[0];
        if (photo) {
          const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || "")); reader.onerror = () => reject(new Error("Could not read the profile photo.")); reader.readAsDataURL(photo); });
          payload.profileImageBase64 = dataUrl.split(",")[1] || "";
          payload.profileImageMimeType = photo.type;
        }
        await request(payload);
      } else {
        const payload = { action: "admin_create_user", username: username.value.trim(), password: password.value, recoveryEmail: email.value.trim(), permissions };
        const photo = profilePhotoInput.files?.[0];
        if (photo) {
          const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || "")); reader.onerror = () => reject(new Error("Could not read the profile photo.")); reader.readAsDataURL(photo); });
          payload.profileImageBase64 = dataUrl.split(",")[1] || "";
          payload.profileImageMimeType = photo.type;
        }
        await request(payload);
      }
      resetForm();
      setSubmitFeedback(successLabel, "success", "Create user");
      await loadUsers();
    } catch (error) { setSubmitFeedback(error.message, "error", restoreLabel); }
    finally { submit.disabled = false; }
  });
  cancel.addEventListener("click", resetForm);
  loadUsers();
});
