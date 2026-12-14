const loginSubmitButton = document.querySelector('#login-form button[type="submit"]');
const defaultLoginButtonText = loginSubmitButton?.innerText || "Sign In";
if (new URLSearchParams(window.location.search).get("auth") === "expired") {
    const notice = document.getElementById("session-expired-notice");
    if (notice) notice.hidden = false;
}
if (new URLSearchParams(window.location.search).get("permission") === "denied" && loginSubmitButton) {
    setLoginButtonState(loginSubmitButton, "No access assigned", "error");
    loginSubmitButton.title = "This account has no page permissions. Sign in with an administrator account and assign access in Settings → User access.";
}

function setLoginButtonState(button, label, state) {
    button.innerText = label;
    button.classList.remove("is-loading", "is-success", "is-error");
    if (state) button.classList.add(`is-${state}`);
}

document.getElementById("login-form").addEventListener("submit", async e => { 
    e.preventDefault(); 
    
    const enteredUser = document.getElementById("login-username").value.trim();
    const enteredPass = document.getElementById("login-password").value;
    const submitBtn = e.target.querySelector('button[type="submit"]');

    submitBtn.disabled = true;
    submitBtn.title = "";
    setLoginButtonState(submitBtn, "Checking...", "loading");

    try {
        const res = await fetch(APPS_SCRIPT_URL, {
            method: "POST",
            body: JSON.stringify({
                action: "login",
                username: enteredUser,
                password: enteredPass
            })
        });
        const result = await res.json();

        if (result.status === "success") {
            if (!result.authToken || !result.role || !result.permissions || typeof result.permissions !== "object") {
                setLoginButtonState(submitBtn, "Deployment outdated", "error");
                submitBtn.title = "Deploy the updated AppsScript-BankDetails-Update.gs, then sign in again.";
                submitBtn.disabled = false;
                return;
            }
            const hasAssignedPermission = Object.values(result.permissions).some(value => Array.isArray(value) && value.length);
            if (String(result.role).trim().toLowerCase() !== "admin" && !hasAssignedPermission) {
                setLoginButtonState(submitBtn, "No access assigned", "error");
                submitBtn.title = "Sign in with an administrator account and assign access in Settings → User access.";
                submitBtn.disabled = false;
                return;
            }
            localStorage.setItem("loanLoggedIn", "true");
            if (result.authToken) localStorage.setItem("loanSessionToken", result.authToken);
            else localStorage.removeItem("loanSessionToken");
            localStorage.setItem("loanRole", String(result.role || "user").trim().toLowerCase());
            localStorage.setItem("loanPermissions", JSON.stringify(result.permissions || {}));
            if (result.profileImageUrl) localStorage.setItem("loanProfileImageUrl", result.profileImageUrl);
            else localStorage.removeItem("loanProfileImageUrl");
            try { sessionStorage.clear(); } catch (_) {}
            
            // Settings এর রিকভারি ডেটা যেন মুছে না যায়, তাই আপডেট করা হচ্ছে
            let currentAuth = JSON.parse(localStorage.getItem("loanAuth")) || {};
            currentAuth.username = result.username || enteredUser;
            if (result.recoveryEmail) currentAuth.recoveryEmail = result.recoveryEmail;
            delete currentAuth.password;
            localStorage.setItem("loanAuth", JSON.stringify(currentAuth));

            
            setLoginButtonState(submitBtn, "Login successful! Redirecting...", "success");

            setTimeout(() => {
                window.location.href = "Dashboard.html"; 
            }, 800);
        } else {
            
            setLoginButtonState(submitBtn, "Sign in failed", "error");
            submitBtn.title = result.message || "Invalid username or password!";
            submitBtn.disabled = false;
        }
    } catch (err) {
        
        setLoginButtonState(submitBtn, err instanceof SyntaxError ? "Invalid response" : "Connection error", "error");
        submitBtn.title = err instanceof SyntaxError
            ? "Apps Script did not return JSON. Check the Web app deployment and access settings."
            : "Could not reach Apps Script. Check the Web app URL and deployment access settings.";
        submitBtn.disabled = false;
        console.error(err);
    }
});

// 🟢 Forgot Username 
function forgotUsername() {
    let currentAuth = JSON.parse(localStorage.getItem("loanAuth"));
    
    if (!currentAuth || !currentAuth.recoveryEmail) {
        alert("No recovery data found! Please set it up from Settings first.");
        return;
    }

    const email = prompt("Enter your registered recovery email:");
    if (!email) return;

    // সেটিংসে দেওয়া ইমেইলের সাথে মেলাচ্ছে
    if (email.trim().toLowerCase() === currentAuth.recoveryEmail.toLowerCase()) {
        const code = prompt("Email matched! Now enter your Secret Recovery Code:");
        if (code === currentAuth.recoveryCode) {
            alert(`✅ Verification Successful!\n\nYour Username is: ${currentAuth.username}`);
        } else {
            alert("❌ Incorrect Secret Code!");
        }
    } else {
        alert("❌ Incorrect Email Address! This does not match your saved recovery email.");
    }
}

// 🟢 Forgot Password
async function forgotPassword() {
    const currentAuth = JSON.parse(localStorage.getItem("loanAuth") || "null");
    if (!currentAuth || !currentAuth.username || !currentAuth.recoveryEmail) {
        alert("No recovery details found. Ask your administrator to reset the password.");
        return;
    }
    const email = prompt("Enter your registered recovery email:");
    if (!email) return;
    if (email.trim().toLowerCase() !== currentAuth.recoveryEmail.toLowerCase()) return alert("Incorrect recovery email.");
    const code = prompt("Enter your Secret Recovery Code:");
    if (code !== currentAuth.recoveryCode) return alert("Incorrect Secret Code!");
    const newPassword = prompt("Set a new password (at least 6 characters):");
    if (!newPassword || newPassword.length < 6) return alert("Password must have at least 6 characters.");
    try {
        const response = await fetch(APPS_SCRIPT_URL, { method: "POST", body: JSON.stringify({ action: "reset_password", username: currentAuth.username, recoveryEmail: email.trim(), newPassword }) });
        const result = await response.json();
        if (result.status !== "success") return alert(result.message || "Could not reset password.");
        delete currentAuth.password;
        localStorage.setItem("loanAuth", JSON.stringify(currentAuth));
        alert("Password reset successfully. Sign in with the new password.");
    } catch (_) { alert("Network error. Please try again."); }
}
function requireLogin() {
    const isLoginPage = window.location.pathname.toLowerCase().includes("login.html");
    if (localStorage.getItem("loanLoggedIn") !== "true" && !isLoginPage) {
        window.location.replace("Login.html");
    }
}
