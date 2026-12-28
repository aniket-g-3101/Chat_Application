const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

const envPath = path.join(__dirname, ".env");
dotenv.config({ path: envPath, quiet: true });
if (fs.existsSync(envPath)) {
  try {
    const parsedEnv = dotenv.parse(fs.readFileSync(envPath));
    for (const [key, value] of Object.entries(parsedEnv)) {
      if (!process.env[key]?.trim() && value?.trim()) {
        process.env[key] = value;
      }
    }
  } catch {
    // Ignore unreadable .env and rely on process.env
  }
}

const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const app = express();
const isProd = process.env.NODE_ENV === "production";

// Hide framework signature
app.disable("x-powered-by");

// Reverse proxy trust (explicit env var or common hosted PaaS platforms)
if (process.env.TRUST_PROXY) {
  const numericProxy = Number(process.env.TRUST_PROXY);
  app.set(
    "trust proxy",
    Number.isNaN(numericProxy) ? process.env.TRUST_PROXY : numericProxy
  );
} else if (
  process.env.RENDER ||
  process.env.RAILWAY_ENVIRONMENT ||
  process.env.FLY_APP_NAME ||
  process.env.HEROKU_APP_NAME
) {
  app.set("trust proxy", 1);
}

function readEnv(key) {
  const raw = process.env[key];
  if (!raw) return "";
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeAuthDomain(value) {
  return value.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

function parseWebAppConfigEnv() {
  const raw = readEnv("FIREBASE_WEBAPP_CONFIG") || readEnv("FIREBASE_CONFIG");
  if (!raw || !raw.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

// Public Firebase Web App config (not a private secret; real access control is
// enforced by firestore.rules, Firebase Auth, and GCP API key referrer limits).
// Always overridden when FIREBASE_* or FIREBASE_WEBAPP_CONFIG env vars are set.
const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyC_T5aky89iZFdZXOQhLCtXVutXmMO7v7c",
  authDomain: "chattrexx.firebaseapp.com",
  projectId: "chattrexx",
  storageBucket: "chattrexx.firebasestorage.app",
  messagingSenderId: "23495067369",
  appId: "1:23495067369:web:8140a94606b45c81d6d278",
  measurementId: "G-5MDKSQECGN",
};

const requiredFirebaseVars = [
  ["FIREBASE_API_KEY", "apiKey"],
  ["FIREBASE_AUTH_DOMAIN", "authDomain"],
  ["FIREBASE_PROJECT_ID", "projectId"],
  ["FIREBASE_STORAGE_BUCKET", "storageBucket"],
  ["FIREBASE_MESSAGING_SENDER_ID", "messagingSenderId"],
  ["FIREBASE_APP_ID", "appId"],
];

function getFirebaseConfigState() {
  const fallback = parseWebAppConfigEnv() || {};
  const config = {};

  for (const [envKey, configKey] of requiredFirebaseVars) {
    let val =
      readEnv(envKey) ||
      String(fallback[configKey] ?? "").trim() ||
      DEFAULT_FIREBASE_CONFIG[configKey];
    if (configKey === "authDomain" && val) {
      val = normalizeAuthDomain(val);
    }
    config[configKey] = val;
  }

  const measurementId =
    readEnv("FIREBASE_MEASUREMENT_ID") ||
    String(fallback.measurementId ?? "").trim() ||
    DEFAULT_FIREBASE_CONFIG.measurementId;
  if (measurementId) {
    config.measurementId = measurementId;
  }

  return { config, missing: [] };
}

const initialConfigState = getFirebaseConfigState();
const authDomainOrigin = initialConfigState.config?.authDomain
  ? `https://${initialConfigState.config.authDomain}`
  : "https://*.firebaseapp.com";

// Security headers & strict Content Security Policy
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "https://www.gstatic.com",
          "https://cdn.tailwindcss.com",
          "https://apis.google.com",
        ],
        scriptSrcAttr: ["'none'"],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://fonts.googleapis.com",
        ],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: [
          "'self'",
          "data:",
          "https://www.gstatic.com",
          "https://lh3.googleusercontent.com",
        ],
        mediaSrc: ["'none'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        connectSrc: [
          "'self'",
          "https://*.googleapis.com",
          "https://*.firebaseio.com",
          "wss://*.firebaseio.com",
          "https://*.firebaseapp.com",
          "https://accounts.google.com",
          authDomainOrigin,
        ],
        frameSrc: [
          "'self'",
          authDomainOrigin,
          "https://*.firebaseapp.com",
          "https://accounts.google.com",
          "https://apis.google.com",
        ],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: isProd ? [] : null,
      },
    },
    // Allow Google OAuth signInWithPopup while protecting opener context
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "same-origin" },
    dnsPrefetchControl: { allow: false },
    permittedCrossDomainPolicies: { permittedPolicies: "none" },
    frameguard: { action: "deny" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    hsts: isProd
      ? { maxAge: 31536000, includeSubDomains: true, preload: true }
      : false,
  })
);

// Restrict browser hardware/powerful APIs & block unexpected HTTP methods
app.use((req, res, next) => {
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()"
  );

  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    res.setHeader("Allow", "GET, HEAD, OPTIONS");
    return res.status(405).json({ error: "Method not allowed" });
  }

  return next();
});

// General rate limiter against brute-force / DoS floods
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: { error: "Too many requests. Please try again later." },
});

const configLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: { error: "Too many config requests. Please slow down." },
});

app.use(generalLimiter);

// Health check
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

function isSameHost(urlString, host) {
  const parsed = new URL(urlString);
  const defaultPort = parsed.protocol === "https:" ? ":443" : ":80";
  const normalizedHost = host.endsWith(defaultPort)
    ? host.slice(0, -defaultPort.length)
    : host;
  return parsed.host === host || parsed.host === normalizedHost;
}

const VALID_HOST_PATTERN = /^[a-zA-Z0-9._-]+(:\d{1,5})?$/;

// Serve Firebase web configuration dynamically from environment variables
app.get("/api/firebase-config", configLimiter, (req, res) => {
  const secFetchSite = req.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return res.status(403).json({ error: "Forbidden origin" });
  }

  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.get("host");
  if (host && !VALID_HOST_PATTERN.test(host)) {
    return res.status(400).json({ error: "Invalid host header" });
  }

  const origin = req.get("origin");
  if (origin && host) {
    try {
      if (!isSameHost(origin, host)) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
    } catch {
      return res.status(403).json({ error: "Invalid origin" });
    }
  } else {
    const referer = req.get("referer");
    if (referer && host) {
      try {
        if (!isSameHost(referer, host)) {
          return res.status(403).json({ error: "Forbidden referer" });
        }
      } catch {
        return res.status(403).json({ error: "Invalid referer" });
      }
    }
  }

  const { config, missing } = getFirebaseConfigState();
  if (!config) {
    console.warn(
      `⚠️  /api/firebase-config 503: missing env vars [${missing.join(", ")}]`
    );
    return res.status(503).json({
      error: "Server is missing required Firebase environment variables.",
      code: "MISSING_FIREBASE_CONFIG",
    });
  }

  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, private"
  );
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  return res.json(config);
});

// Return 404 for any unknown API route
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Endpoint not found" });
});

// Block hidden dotfile/dotdir probing, null bytes, control chars, and backslashes
app.use((req, res, next) => {
  let decodedPath = req.path;
  try {
    decodedPath = decodeURIComponent(req.path);
  } catch {
    return res.status(400).send("Bad request");
  }
  if (/[\u0000-\u001F\u007F\\]/.test(decodedPath)) {
    return res.status(400).send("Bad request");
  }
  const segments = decodedPath.split("/").filter(Boolean);
  if (segments.some((seg) => seg.startsWith("."))) {
    return res.status(404).send("Not found");
  }
  return next();
});

// Serve static frontend files safely (deny dotfiles like .env/.git)
app.use(
  express.static(path.join(__dirname, "public"), {
    dotfiles: "deny",
    index: false,
    etag: true,
    setHeaders: (res, filePath) => {
      if (
        filePath.endsWith(".html") ||
        filePath.endsWith(".js") ||
        filePath.endsWith(".css")
      ) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  })
);

// Explicit page routes
app.get(["/", "/login"], (req, res) => {
  res.sendFile(path.join(__dirname, "public", "login.html"));
});

app.get("/register", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "register.html"));
});

app.get("/chat", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "chat.html"));
});

// Fallback only for extensionless navigation routes; 404 for missing assets
app.get("*", (req, res) => {
  if (path.extname(req.path)) {
    return res.status(404).send("Not found");
  }
  return res.sendFile(path.join(__dirname, "public", "login.html"));
});

// Global error handler without leaking stack traces
app.use((err, req, res, next) => {
  console.error("Unhandled server error:", err.message);
  res.status(500).json({ error: "Internal server error" });
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => {
  const { config, missing } = getFirebaseConfigState();
  if (!config) {
    console.warn(
      `⚠️  Warning: Missing Firebase environment variables: ${missing.join(", ")}`
    );
  }
  console.log(`🔒 Secure server running at http://localhost:${PORT}`);
});
