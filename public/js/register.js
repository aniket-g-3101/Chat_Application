import {
  createUserWithEmailAndPassword,
  updateProfile,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  doc,
  setDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import {
  getFirebaseServices,
  waitForAuthReady,
  mapAuthError,
} from "/js/firebase-init.js";

const form = document.getElementById("registerForm");
const usernameInput = document.getElementById("username");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const confirmInput = document.getElementById("confirmPassword");
const submitBtn = document.getElementById("registerSubmitBtn");
const errorMsg = document.getElementById("errorMsg");

const USERNAME_PATTERN = /^[a-zA-Z0-9_ .-]{3,30}$/;
let isRegistering = false;

function showError(message) {
  errorMsg.textContent = message;
  errorMsg.classList.remove("hidden");
}

function clearError() {
  errorMsg.textContent = "";
  errorMsg.classList.add("hidden");
}

function validateInputs(username, email, password, confirm) {
  if (!USERNAME_PATTERN.test(username)) {
    return "Username must be 3-30 characters and contain only letters, numbers, spaces, dots, underscores, or hyphens.";
  }
  if (!email || email.length > 254) {
    return "Please enter a valid email address.";
  }
  if (password.length < 8 || password.length > 128) {
    return "Password must be between 8 and 128 characters.";
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include at least one letter and one number.";
  }
  if (password !== confirm) {
    return "Passwords do not match.";
  }
  return null;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearError();

  const username = usernameInput.value.trim();
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  const confirm = confirmInput.value;

  const validationError = validateInputs(username, email, password, confirm);
  if (validationError) {
    showError(validationError);
    return;
  }

  isRegistering = true;
  submitBtn.disabled = true;

  try {
    const { auth, db } = await getFirebaseServices();
    const userCred = await createUserWithEmailAndPassword(
      auth,
      email,
      password
    );

    await updateProfile(userCred.user, {
      displayName: username,
    });
    await userCred.user.getIdToken(true);

    await setDoc(doc(db, "users", userCred.user.uid), {
      username,
      email,
      createdAt: serverTimestamp(),
    });

    await waitForAuthReady(auth);
    window.location.replace("/chat.html");
  } catch (err) {
    isRegistering = false;
    submitBtn.disabled = false;
    showError(
      err?.message?.startsWith("Config request failed")
        ? `Unable to initialize registration (${err.message}). Please check your connection and try again.`
        : mapAuthError(err)
    );
  }
});

async function init() {
  try {
    const { auth } = await getFirebaseServices();
    await waitForAuthReady(auth);

    onAuthStateChanged(auth, (user) => {
      if (user && !isRegistering) {
        window.location.replace("/chat.html");
      }
    });
  } catch (err) {
    const detail = err?.code || err?.message || "unknown";
    console.error("Registration initialization failed:", detail);
    showError(
      `Unable to initialize registration (${detail}). Please check your connection and try again.`
    );
  }
}

init();

