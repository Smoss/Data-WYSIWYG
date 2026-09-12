(() => {
  const search = document.querySelector("#search");
  const sections = [...document.querySelectorAll(".doc-section")];
  const nav = [...document.querySelectorAll("nav a")];
  const status = document.querySelector("#search-status");
  function filter() {
    const words = search.value
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    let matches = 0;
    sections.forEach((section, i) => {
      const content = section.textContent.toLowerCase();
      const visible = words.every((word) => content.includes(word));
      section.hidden = !visible;
      nav[i].hidden = !visible;
      if (visible) matches++;
    });
    status.textContent = words.length
      ? `${matches} matching guide${matches === 1 ? "" : "s"}`
      : "";
    document.querySelector("#no-results").hidden = matches !== 0;
  }
  search.addEventListener("input", filter);
  document.addEventListener("keydown", (event) => {
    if (
      event.key === "/" &&
      !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)
    ) {
      event.preventDefault();
      search.focus();
    }
    if (event.key === "Escape" && document.activeElement === search) {
      search.value = "";
      filter();
      search.blur();
    }
  });
  document.querySelectorAll('a[href^="#"]').forEach((link) =>
    link.addEventListener("click", () => {
      if (search.value) {
        search.value = "";
        filter();
      }
    }),
  );
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting);
      if (!visible.length) return;
      const id = visible[0].target.id;
      nav.forEach((link) => {
        if (link.hash === `#${id}`) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    },
    { rootMargin: "-10% 0px -70% 0px" },
  );
  sections.forEach((section) => observer.observe(section));
  document.querySelectorAll(".copy").forEach((button) =>
    button.addEventListener("click", async () => {
      const text = button
        .closest(".code-block")
        .querySelector("code").textContent;
      let copied = false;
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.append(area);
        area.select();
        try {
          copied = document.execCommand("copy");
        } catch {
          /* Manual selection remains available. */
        }
        area.remove();
        button.focus();
      }
      button.textContent = copied ? "Copied!" : "Select code to copy";
      setTimeout(() => {
        button.textContent = "Copy";
      }, 1800);
    }),
  );
  document.querySelector("#theme").addEventListener("click", (event) => {
    const dark = document.body.classList.toggle("dark");
    event.currentTarget.setAttribute("aria-pressed", String(dark));
    event.currentTarget.textContent = dark
      ? "Use light theme"
      : "Use dark theme";
  });
  document
    .querySelector("#print")
    .addEventListener("click", () => window.print());
})();
