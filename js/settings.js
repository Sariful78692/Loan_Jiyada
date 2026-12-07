document.addEventListener("DOMContentLoaded", function () {
    if (localStorage.getItem("loanLoggedIn") !== "true") {
        window.location.replace("Login.html");
    }

    let currentAuth = JSON.parse(localStorage.getItem("loanAuth")) || { username: "admin" };
    const currentUsername = currentAuth.username || "admin";
    document.getElementById("display-current-username").innerText = `Current username: ${currentUsername}`;
    document.getElementById("profile-display-name")?.replaceChildren(document.createTextNode(currentUsername));
    const profileTitle = document.getElementById("profile-card-title");
    if (profileTitle) profileTitle.textContent = localStorage.getItem("loanRole") === "admin" ? "Admin profile" : "User profile";

    // Update Username
    document.getElementById("form-username").addEventListener("submit", async function (e) {
        e.preventDefault();
        const newUsername = document.getElementById("new-username").value.trim();
        const pass = document.getElementById("auth-password-user").value;
        const response = await postAppData({ action: "change_username", username: currentAuth.username, currentPassword: pass, newUsername });
        const result = await response.json();
        if (result.status !== "success") return alert(result.message || "Could not update username.");
        currentAuth.username = result.username || newUsername;
        delete currentAuth.password;
        localStorage.setItem("loanAuth", JSON.stringify(currentAuth));
        if (result.authToken) localStorage.setItem("loanSessionToken", result.authToken);
        alert("Username updated successfully!");
        location.reload();
    });

    // Update Password
    document.getElementById("form-password").addEventListener("submit", async function (e) {
        e.preventDefault();
        const currentPass = document.getElementById("current-password").value;
        const newPass = document.getElementById("new-password").value;
        const confirmPass = document.getElementById("confirm-password").value;

        if (newPass !== confirmPass) {
            alert("New passwords do not match!");
            return;
        }

        const response = await postAppData({ action: "change_password", username: currentAuth.username, currentPassword: currentPass, newPassword: newPass });
        const result = await response.json();
        if (result.status !== "success") return alert(result.message || "Could not update password.");
        delete currentAuth.password;
        localStorage.setItem("loanAuth", JSON.stringify(currentAuth));
        alert("Password updated successfully!");
        document.getElementById("form-password").reset();
    });

    // 🟢 Update Recovery Email & Secret Code
    document.getElementById("form-recovery").addEventListener("submit", async function (e) {
        e.preventDefault();
        const recoveryEmail = document.getElementById("recovery-email").value.trim();
        const recoveryCode = document.getElementById("recovery-code").value.trim();
        const pass = document.getElementById("auth-password-recovery").value;

        const response = await postAppData({ action: "change_recovery_email", username: currentAuth.username, currentPassword: pass, recoveryEmail });
        const result = await response.json();
        if (result.status !== "success") return alert(result.message || "Could not save recovery email.");
        currentAuth.recoveryEmail = recoveryEmail;
        currentAuth.recoveryCode = recoveryCode;
        delete currentAuth.password;
        localStorage.setItem("loanAuth", JSON.stringify(currentAuth));
        alert("Recovery email and local verification code saved.");
        document.getElementById("form-recovery").reset();
    });
});
