document.querySelectorAll("[data-toggle-password]").forEach((button) => {
  const targetId = button.getAttribute("data-toggle-password");
  const input = targetId ? document.getElementById(targetId) : null;
  if (!input) return;

  button.addEventListener("click", () => {
    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    button.textContent = isHidden ? "Hide" : "Show";
    button.setAttribute(
      "aria-label",
      isHidden ? "Hide password" : "Show password"
    );
    button.setAttribute("aria-pressed", String(isHidden));
  });
});
