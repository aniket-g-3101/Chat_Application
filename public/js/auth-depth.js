const prefersReducedMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)"
).matches;
const hasFinePointer = window.matchMedia(
  "(hover: hover) and (pointer: fine)"
).matches;

// 1. Hardware-accelerated 3D tilt & subtle studio specular tracking
if (!prefersReducedMotion && hasFinePointer) {
  document.querySelectorAll("[data-tilt-stage]").forEach((stage) => {
    const surface = stage.querySelector("[data-tilt-surface]");
    if (!surface) return;

    let targetX = -4;
    let targetY = 7;
    let currentX = -4;
    let currentY = 7;
    let rafId = null;

    function animate() {
      currentX += (targetX - currentX) * 0.1;
      currentY += (targetY - currentY) * 0.1;
      surface.style.setProperty("--rx", `${currentX.toFixed(2)}deg`);
      surface.style.setProperty("--ry", `${currentY.toFixed(2)}deg`);

      if (
        Math.abs(targetX - currentX) > 0.04 ||
        Math.abs(targetY - currentY) > 0.04
      ) {
        rafId = requestAnimationFrame(animate);
      } else {
        rafId = null;
      }
    }

    function schedule() {
      if (!rafId) rafId = requestAnimationFrame(animate);
    }

    stage.addEventListener("pointermove", (e) => {
      const rect = stage.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      targetY = (px - 0.5) * 18;
      targetX = (0.5 - py) * 14;
      surface.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
      surface.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
      schedule();
    });

    stage.addEventListener("pointerleave", () => {
      targetX = -4;
      targetY = 7;
      surface.style.setProperty("--mx", "35%");
      surface.style.setProperty("--my", "22%");
      schedule();
    });
  });
}

// 2. Interactive step deck sync on Register page
const stepCards = document.querySelectorAll("[data-step-card]");
if (stepCards.length > 0) {
  function setActiveStep(stepNumber) {
    stepCards.forEach((card) => {
      card.setAttribute(
        "data-active",
        card.getAttribute("data-step-card") === String(stepNumber)
          ? "true"
          : "false"
      );
    });
  }

  const fieldStepMap = {
    username: 1,
    email: 1,
    password: 2,
    confirmPassword: 2,
    registerSubmitBtn: 3,
  };

  Object.entries(fieldStepMap).forEach(([id, step]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("focusin", () => setActiveStep(step));
  });
}

// 3. Live password strength indicator on Register page (GPU scaleX transform)
const passwordInput = document.getElementById("password");
const strengthBar = document.querySelector("[data-strength-bar]");
const strengthLabel = document.querySelector("[data-strength-label]");

if (passwordInput && strengthBar && strengthLabel) {
  passwordInput.addEventListener("input", () => {
    const val = passwordInput.value;
    let score = 0;
    if (val.length >= 8) score += 1;
    if (/[a-zA-Z]/.test(val)) score += 1;
    if (/[0-9]/.test(val)) score += 1;
    if (val.length >= 12 || /[^a-zA-Z0-9]/.test(val)) score += 1;

    if (!val) {
      strengthBar.style.transform = "scaleX(0)";
      strengthBar.setAttribute("data-level", "none");
      strengthLabel.textContent = "Use 8+ chars with a letter and number.";
      return;
    }

    const ratio = score / 4;
    strengthBar.style.transform = `scaleX(${ratio})`;
    if (score <= 1) {
      strengthBar.setAttribute("data-level", "weak");
      strengthLabel.textContent = "Weak — add length, letters, and a number.";
    } else if (score === 2) {
      strengthBar.setAttribute("data-level", "fair");
      strengthLabel.textContent = "Fair — almost there.";
    } else if (score === 3) {
      strengthBar.setAttribute("data-level", "good");
      strengthLabel.textContent = "Good — meets requirements.";
    } else {
      strengthBar.setAttribute("data-level", "strong");
      strengthLabel.textContent = "Strong password.";
    }
  });
}
