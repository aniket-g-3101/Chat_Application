const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const app = express();
const isProd = process.env.NODE_ENV === "production";

// Hide framework signature
app.disable("x-powered-by");

// Optional reverse proxy trust (e.g., Render, Railway, Nginx)
if (process.env.TRUST_PROXY) {
  const numericProxy = Number(process.env.TRUST_PROXY);
  app.set(
    "trust proxy",
    Number.isNaN(numericProxy) ? process.env.TRUST_PROXY : numericProxy
  );
}

const requiredFirebaseVars = [
  "FIREBASE_API_KEY",
  "FIREBASE_AUTH_DOMAIN",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_STORAGE_BUCKET",
  "FIREBASE_MESSAGING_SENDER_ID",
  "FIREBASE_APP_ID",
];

function getFirebaseConfig() {
  const missing = requiredFirebaseVars.filter(
    (key) => !process.env[key]?.trim()
  );
  if (missing.length > 0) {
    return null;
  }

  const config = {
    apiKey: process.env.FIREBASE_API_KEY.trim(),
    authDomain: process.env.FIREBASE_AUTH_DOMAIN.trim(),
    projectId: process.env.FIREBASE_PROJECT_ID.trim(),
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET.trim(),
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID.trim(),
    appId: process.env.FIREBASE_APP_ID.trim(),
  };

  if (process.env.FIREBASE_MEASUREMENT_ID?.trim()) {
    config.measurementId = process.env.FIREBASE_MEASUREMENT_ID.trim();
  }

  return config;
}

const authDomainOrigin = process.env.FIREBASE_AUTH_DOMAIN
  ? `https://${process.env.FIREBASE_AUTH_DOMAIN}`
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
    frameguard: { action: "deny" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    hsts: isProd
      ? { maxAge: 31536000, includeSubDomains: true, preload: true }
      : false,
  })
);

// Restrict browser hardware/powerful APIs
app.use((req, res, next) => {
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  );
  next();
});

// Parse JSON safely with tight body limit
app.use(express.json({ limit: "16kb" }));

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

// Serve Firebase web configuration dynamically from environment variables
app.get("/api/firebase-config", configLimiter, (req, res) => {
  const secFetchSite = req.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return res.status(403).json({ error: "Forbidden origin" });
  }

  const origin = req.get("origin");
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.get("host");
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      const defaultPort = originUrl.protocol === "https:" ? ":443" : ":80";
      const normalizedHost = host.endsWith(defaultPort)
        ? host.slice(0, -defaultPort.length)
        : host;
      if (originUrl.host !== host && originUrl.host !== normalizedHost) {
        return res.status(403).json({ error: "Forbidden origin" });
      }
    } catch {
      return res.status(403).json({ error: "Invalid origin" });
    }
  }

  const config = getFirebaseConfig();
  if (!config) {
    return res
      .status(503)
      .json({ error: "Application configuration is incomplete." });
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

// Block hidden dotfile/dotdir probing (including URL-encoded variants like /%2eenv)
app.use((req, res, next) => {
  let decodedPath = req.path;
  try {
    decodedPath = decodeURIComponent(req.path);
  } catch {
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
      if (filePath.endsWith(".html") || filePath.endsWith(".js")) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  })
);

// Explicit page routes
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "login.html"));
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
  if (!getFirebaseConfig()) {
    console.warn(
      "⚠️  Warning: One or more FIREBASE_* environment variables are missing in .env"
    );
  }
  console.log(`🔒 Secure server running at http://localhost:${PORT}`);
});
