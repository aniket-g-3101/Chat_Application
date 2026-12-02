import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  initializeAuth,
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  browserPopupRedirectResolver,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

let servicesPromise = null;

/**
 * Fetches Firebase configuration from the server at runtime and initializes
 * Firebase App, Auth (with explicit mobile-safe persistence), and Firestore once.
 */
export function getFirebaseServices() {
  if (!servicesPromise) {
    servicesPromise = (async () => {
      const response = await fetch("/api/firebase-config", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (!response.ok) {
        throw new Error("Unable to load application configuration.");
      }

      const firebaseConfig = await response.json();
      const app = initializeApp(firebaseConfig);

      let auth;
      try {
        auth = initializeAuth(app, {
          persistence: [
            indexedDBLocalPersistence,
            browserLocalPersistence,
            browserSessionPersistence,
          ],
          popupRedirectResolver: browserPopupRedirectResolver,
        });
      } catch (err) {
        if (err?.code === "auth/already-initialized") {
          auth = getAuth(app);
        } else {
          throw err;
        }
      }

      await auth.authStateReady();
      const db = getFirestore(app);
      return { app, auth, db };
    })();
  }
  return servicesPromise;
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

