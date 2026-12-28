import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

let servicesPromise = null;

class ConfigRequestError extends Error {
  constructor(status, serverError, serverCode) {
    super(`Config request failed (${status})`);
    this.name = "ConfigRequestError";
    this.status = status;
    this.serverError = serverError || "";
    this.serverCode = serverCode || "";
  }
}

async function fetchFirebaseConfig() {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = await fetch("/api/firebase-config", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });

    if (response.ok) {
      return response.json();
    }

    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    const isDeterministicMissingConfig =
      response.status === 503 && body?.code === "MISSING_FIREBASE_CONFIG";
    const isTransientGatewayError =
      (response.status === 502 ||
        response.status === 503 ||
        response.status === 504) &&
      !isDeterministicMissingConfig;

    if (isTransientGatewayError && attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      continue;
    }

    throw new ConfigRequestError(response.status, body?.error, body?.code);
  }
}

/**
 * Fetches Firebase configuration from the server at runtime and initializes
 * Firebase App, Auth, and Firestore once.
 */
export function getFirebaseServices() {
  if (!servicesPromise) {
    servicesPromise = (async () => {
      try {
        const firebaseConfig = await fetchFirebaseConfig();
        const app = initializeApp(firebaseConfig);
        const auth = getAuth(app);
        await waitForAuthReady(auth);

        const db = getFirestore(app);
        return { app, auth, db };
      } catch (err) {
        servicesPromise = null;
        throw err;
      }
    })();
  }
  return servicesPromise;
}

/**
 * Formats initialization / config fetch errors without blaming client network on server 503s.
 */
export function formatInitError(err, action = "authentication") {
  if (err?.name === "ConfigRequestError") {
    if (err.serverCode === "MISSING_FIREBASE_CONFIG") {
      return `Unable to initialize ${action}: server Firebase configuration is missing (503). Set the FIREBASE_* environment variables on the server and restart/redeploy.`;
    }
    if (err.status === 403) {
      return `Unable to initialize ${action}: request origin was rejected (403).`;
    }
    return `Unable to initialize ${action} (Config request failed (${err.status})). Please check your connection and try again.`;
  }

  const detail = err?.code || err?.message || "unknown";
  return `Unable to initialize ${action} (${detail}). Please check your connection and try again.`;
}

/**
 * Waits for Firebase Auth persistence hydration without rejecting on restricted browsers.
 */
export async function waitForAuthReady(auth) {
  try {
    await auth.authStateReady();
  } catch (stateErr) {
    console.warn("authStateReady fallback:", stateErr?.code || stateErr?.message);
  }
}

/**
 * Maps Firebase Auth error codes to safe, non-enumerating user messages.
 */
export function mapAuthError(err) {
  const code = err?.code || "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Invalid email or password.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/email-already-in-use":
      return "An account with this email already exists.";
    case "auth/weak-password":
      return "Password is too weak. Use at least 8 characters with letters and numbers.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a few minutes and try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Sign-in was cancelled.";
    case "auth/popup-blocked":
      return "Sign-in popup was blocked by your browser. Please allow popups and try again.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized for sign-in.";
    case "auth/operation-not-supported-in-this-environment":
      return "Sign-in is not supported in this browser environment.";
    case "auth/network-request-failed":
      return "Network error. Please check your connection and try again.";
    default:
      return "Authentication failed. Please try again.";
  }
}

