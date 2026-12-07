document.addEventListener("DOMContentLoaded", () => {
  const fileInput = document.getElementById("profile-photo-file");
  const preview = document.getElementById("profile-photo-image");
  const previewWrap = document.getElementById("profile-photo-preview");
  const saveButton = document.getElementById("save-profile-photo");
  const removeButton = document.getElementById("remove-profile-photo");
  if (!fileInput || !preview || !saveButton || !removeButton) return;

  const currentAuth = JSON.parse(localStorage.getItem("loanAuth") || "{}");
  const username = currentAuth.username || "";
  const showPreview = url => {
    preview.onerror = () => {
      preview.hidden = true;
      previewWrap.classList.remove("has-photo");
    };
    preview.addEventListener("appimagesourceerror", () => {
      preview.hidden = true;
      previewWrap.classList.remove("has-photo");
    }, { once: true });
    if (!url) {
      preview.removeAttribute("src");
      preview.hidden = true;
      previewWrap.classList.remove("has-photo");
      return;
    }
    preview.hidden = false;
    previewWrap.classList.add("has-photo");
    setImageSourceWithFallback(preview, url);
  };
  showPreview(localStorage.getItem("loanProfileImageUrl"));

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type) || file.size > 1024 * 1024) {
      fileInput.value = "";
      showToast("Choose a PNG, JPG, WEBP, or GIF image up to 1 MB.", "warning");
      return;
    }
    showPreview(URL.createObjectURL(file));
  });

  const readImage = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.readAsDataURL(file);
  });

  saveButton.addEventListener("click", async () => {
    const file = fileInput.files?.[0];
    if (!username) return showToast("Could not identify the signed-in user. Sign in again.", "error");
    if (!file) return showToast("Choose a profile photo first.", "warning");
    saveButton.disabled = true;
    const oldLabel = saveButton.textContent;
    saveButton.textContent = "Uploading...";
    try {
      const dataUrl = await readImage(file);
      const response = await postAppData({
        action: "update_profile_image",
        username,
        profileImageBase64: dataUrl.split(",")[1] || "",
        profileImageMimeType: file.type
      });
      const result = await response.json();
      if (!response.ok || result.status !== "success") throw new Error(result.message || "Could not save the profile photo.");
      const savedUrl = result.profileImageUrl || "";
      if (savedUrl) localStorage.setItem("loanProfileImageUrl", savedUrl);
      else localStorage.removeItem("loanProfileImageUrl");
      showPreview(savedUrl || URL.createObjectURL(file));
      applyProfilePhotoToSidebar_(savedUrl);
      fileInput.value = "";
      showToast("Profile photo updated.", "success");
    } catch (error) {
      showToast(error.message || "Could not save the profile photo.", "error");
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = oldLabel;
    }
  });

  removeButton.addEventListener("click", async () => {
    if (!username) return showToast("Could not identify the signed-in user. Sign in again.", "error");
    removeButton.disabled = true;
    try {
      const response = await postAppData({ action: "update_profile_image", username, removeProfileImage: true });
      const result = await response.json();
      if (!response.ok || result.status !== "success") throw new Error(result.message || "Could not remove the profile photo.");
      localStorage.removeItem("loanProfileImageUrl");
      fileInput.value = "";
      showPreview("");
      applyProfilePhotoToSidebar_("");
      showToast("Profile photo removed.", "success");
    } catch (error) {
      showToast(error.message || "Could not remove the profile photo.", "error");
    } finally {
      removeButton.disabled = false;
    }
  });
});
