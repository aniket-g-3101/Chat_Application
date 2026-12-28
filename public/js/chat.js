import {
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  Timestamp,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import {
  getFirebaseServices,
  waitForAuthReady,
} from "/js/firebase-init.js";

const MAX_MESSAGE_LENGTH = 1000;
const SEND_COOLDOWN_MS = 400;
const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;

const appContainer = document.querySelector(".app-container");
const messagesDiv = document.getElementById("messages");
const messagesContainer = document.querySelector(".messages-container");
const input = document.getElementById("messageInput");
const sendBtn = document.getElementById("sendBtn");
const welcome = document.getElementById("welcome");
const logoutBtn = document.getElementById("logoutBtn");

let currentUser = null;
let shouldScrollAfterSend = false;
let isInitialLoad = true;
let isSending = false;
let lastSentAt = 0;
let unsubscribeMessages = null;
const renderedMessageIds = new Set();

function stripControlChars(value) {
  return String(value ?? "").replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g,
    ""
  );
}

function isUserAtBottom() {
  const threshold = 100;
  return (
    messagesContainer.scrollHeight -
      messagesContainer.scrollTop -
      messagesContainer.clientHeight <
    threshold
  );
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  });
}

// Render message bubble safely using textContent only (immune to XSS)
function renderMessage(data) {
  const username = stripControlChars(data.username || "Anonymous").slice(0, 60);
  const text = stripControlChars(data.text || "").slice(0, MAX_MESSAGE_LENGTH);
  const time = data.timestamp?.toDate
    ? data.timestamp.toDate().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  const isSelf = Boolean(data.uid && data.uid === currentUser.uid);

  const wrapper = document.createElement("div");
  wrapper.className = `message ${isSelf ? "text-right" : "text-left"}`;

  const meta = document.createElement("div");
  meta.className = `text-xs text-gray-500 dark:text-gray-400 mb-1 ${
    isSelf ? "mr-1" : "ml-1"
  }`;
  meta.textContent = time ? `${username} • ${time}` : username;

  const bubble = document.createElement("div");
  bubble.className = `inline-block px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl max-w-[85%] sm:max-w-md lg:max-w-lg break-words shadow-sm ${
    isSelf
      ? "bg-gradient-to-r from-blue-500 to-blue-600 text-white"
      : "bg-white dark:bg-gray-700 text-gray-900 dark:text-white border border-gray-200 dark:border-gray-600"
  }`;
  bubble.textContent = text;

  wrapper.appendChild(meta);
  wrapper.appendChild(bubble);
  messagesDiv.appendChild(wrapper);
}

function listenForMessages(db) {
  if (unsubscribeMessages) {
    unsubscribeMessages();
  }

  const q = query(
    collection(db, "messages"),
    orderBy("timestamp", "asc"),
    limit(100)
  );

  unsubscribeMessages = onSnapshot(
    q,
    (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === "added" && !renderedMessageIds.has(change.doc.id)) {
          renderedMessageIds.add(change.doc.id);
          renderMessage(change.doc.data());
        }
      });

      if (isInitialLoad) {
        scrollToBottom();
      } else if (shouldScrollAfterSend) {
        scrollToBottom();
        shouldScrollAfterSend = false;
      } else if (isUserAtBottom()) {
        scrollToBottom();
      }

      isInitialLoad = false;
    },
    (error) => {
      console.error("Message listener error:", error?.code || "unknown");
    }
  );
}

async function sendMessage(db) {
  if (!currentUser || isSending) return;

  const now = Date.now();
  if (now - lastSentAt < SEND_COOLDOWN_MS) return;

  const rawText = stripControlChars(input.value).trim();
  if (!rawText) return;

  const text = rawText.slice(0, MAX_MESSAGE_LENGTH);

  isSending = true;
  sendBtn.disabled = true;
  shouldScrollAfterSend = true;
  input.value = "";

  try {
    const displayUsername = stripControlChars(
      currentUser.displayName || currentUser.email || "User"
    ).slice(0, 60);

    await addDoc(collection(db, "messages"), {
      text,
      username: displayUsername,
      uid: currentUser.uid,
      timestamp: serverTimestamp(),
      expireAt: Timestamp.fromMillis(Date.now() + FIFTEEN_DAYS_MS),
    });

    lastSentAt = Date.now();
  } catch (error) {
    console.error("Error sending message:", error?.code || "unknown");
    input.value = text;
    shouldScrollAfterSend = false;
  } finally {
    isSending = false;
    sendBtn.disabled = false;
  }
}

async function init() {
  try {
    const { auth, db } = await getFirebaseServices();
    await waitForAuthReady(auth);

    onAuthStateChanged(auth, (user) => {
      if (!user) {
        if (unsubscribeMessages) {
          unsubscribeMessages();
          unsubscribeMessages = null;
        }
        renderedMessageIds.clear();
        messagesDiv.textContent = "";
        window.location.replace("/login.html");
        return;
      }

      currentUser = user;
      welcome.textContent = stripControlChars(
        user.displayName || user.email || ""
      ).slice(0, 60);
      appContainer.classList.remove("hidden");
      listenForMessages(db);
    });

    sendBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      sendMessage(db);
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage(db);
      }
    });

    logoutBtn.addEventListener("click", async () => {
      try {
        if (unsubscribeMessages) {
          unsubscribeMessages();
          unsubscribeMessages = null;
        }
        renderedMessageIds.clear();
        await signOut(auth);
        window.location.replace("/login.html");
      } catch (error) {
        console.error("Logout error:", error?.code || "unknown");
      }
    });
  } catch (err) {
    console.error("Chat initialization failed:", err?.code || "unknown");
  }
}

init();

