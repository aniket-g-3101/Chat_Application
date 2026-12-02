import {
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  doc,
  setDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { getFirebaseServices, mapAuthError } from "/js/firebase-init.js";

const form = document.getElementById("loginForm");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const submitBtn = document.getElementById("loginSubmitBtn");
const errorMsg = document.getElementById("errorMsg");
const googleLoginBtn = document.getElementById("googleLoginBtn");
const googleIcon = document.getElementById("googleIcon");
const googleBtnText = document.getElementById("googleBtnText");

let isAuthenticating = false;

function showError(message) {
  errorMsg.textContent = message;
  errorMsg.classList.remove("hidden");
}

function clearError() {
  errorMsg.textContent = "";
  errorMsg.classList.add("hidden");
}

function showGoogleLoading(loading) {
  if (loading) {
    googleIcon.style.display = "none";
    googleBtnText.textContent = "";
    const spinner = document.createElement("span");
    spinner.className = "loading";
    spinner.setAttribute("aria-label", "Signing in");
    googleBtnText.appendChild(spinner);
    googleLoginBtn.disabled = true;
    googleLoginBtn.style.opacity = "0.6";
  } else {
    googleIcon.style.display = "block";
    googleBtnText.textContent = "Continue with Google";
    googleLoginBtn.disabled = false;
    googleLoginBtn.style.opacity = "1";
  }
}

async function saveUser(db, user) {
  try {
    await setDoc(
      doc(db, "users", user.uid),
      {
        username: (user.displayName || user.email || "User").slice(0, 50),
        email: user.email || "",
        photoURL: user.photoURL || "",
        provider: "google",
        lastLogin: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.error("Error saving user profile:", err?.code || "unknown");
  }
}

async function waitForAuthReady(auth) {
  try {
    await auth.authStateReady();
  } catch {
    // Continue with onAuthStateChanged even if persistence hydration warns
  }
}

async function init() {
  try {
    const { auth, db } = await getFirebaseServices();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    // Check redirect result first in case a fallback redirect flow completed
    isAuthenticating = true;
    try {
      const result = await getRedirectResult(auth);
      if (result?.user) {
        showGoogleLoading(true);
        await saveUser(db, result.user);
        await waitForAuthReady(auth);
        window.location.replace("/chat.html");
        return;
      }
    } catch (err) {
      showError(mapAuthError(err));
    } finally {
      isAuthenticating = false;
    }

    await waitForAuthReady(auth);

    // Redirect already-authenticated users to chat
    onAuthStateChanged(auth, (user) => {
      if (user && !isAuthenticating) {
        window.location.replace("/chat.html");
      }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearError();

      const email = emailInput.value.trim();
      const password = passwordInput.value;
      if (!email || !password) {
        showError("Please enter both email and password.");
        return;
      }

      isAuthenticating = true;
      submitBtn.disabled = true;
      try {
        await signInWithEmailAndPassword(auth, email, password);
        await waitForAuthReady(auth);
        window.location.replace("/chat.html");
      } catch (err) {
        isAuthenticating = false;
        submitBtn.disabled = false;
        showError(mapAuthError(err));
      }
    });

    googleLoginBtn.addEventListener("click", async () => {
      clearError();
      isAuthenticating = true;
      showGoogleLoading(true);

      try {
        // Use signInWithPopup on both desktop and mobile (inside direct click gesture)
        // to avoid cross-origin storage partitioning failures with signInWithRedirect.
        const result = await signInWithPopup(auth, provider);
        await saveUser(db, result.user);
        await waitForAuthReady(auth);
        window.location.replace("/chat.html");
      } catch (err) {
        if (
          err?.code === "auth/popup-blocked" ||
          err?.code === "auth/operation-not-supported-in-this-environment"
        ) {
          try {
            await signInWithRedirect(auth, provider);
            return;
          } catch (redirectErr) {
            showError(mapAuthError(redirectErr));
          }
        } else {
          showError(mapAuthError(err));
        }
        isAuthenticating = false;
        showGoogleLoading(false);
      }
    });
  } catch (err) {
    const detail = err?.code || err?.message || "unknown";
    console.error("Authentication initialization failed:", detail);
    showError(
      `Unable to initialize authentication (${detail}). Please check your connection and try again.`
    );
  }
}

init();

