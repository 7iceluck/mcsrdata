(() => {
  const scriptUrl = document.currentScript.src;
  const homeUrl = new URL("../../", scriptUrl);
  const header = document.createElement("header");
  header.className = "site-header";
  header.setAttribute("aria-label", "Site navigation");

  const brandGroup = document.createElement("div");
  brandGroup.className = "site-brand-group";

  const logoSlot = document.createElement("span");
  logoSlot.className = "site-logo-slot";
  logoSlot.setAttribute("aria-hidden", "true");

  const brand = document.createElement("a");
  brand.className = "site-brand";
  brand.href = homeUrl.href;
  brand.textContent = "MCSRDATA";
  brandGroup.append(logoSlot, brand);
  header.append(brandGroup);

  const tools = document.createElement("div");
  tools.className = "site-header-tools";

  const languageLabel = document.createElement("label");
  languageLabel.className = "sr-only";
  languageLabel.htmlFor = "site-language";
  languageLabel.textContent = "Language";

  const language = document.createElement("select");
  language.id = "site-language";
  language.className = "site-language";
  language.setAttribute("aria-label", "Language");
  const english = document.createElement("option");
  english.value = "en";
  english.textContent = "English";
  const simplifiedChinese = document.createElement("option");
  simplifiedChinese.value = "zh-CN";
  simplifiedChinese.textContent = "简体中文";
  language.append(english, simplifiedChinese);

  const github = document.createElement("a");
  github.className = "site-github";
  github.href = "https://github.com/7iceluck/mcsrdata";
  github.setAttribute("aria-label", "GitHub");
  github.title = "GitHub";

  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    "M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.53v-2.08c-3.1.68-3.76-1.32-3.76-1.32-.5-1.3-1.24-1.65-1.24-1.65-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 .1.75 2.23 3.28 1.59.1-.73.39-1.22.7-1.5-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.16-3-.12-.28-.5-1.42.11-2.96 0 0 .95-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.1-1.45 3.04-1.15 3.04-1.15.61 1.54.23 2.68.11 2.96.72.78 1.16 1.78 1.16 3 0 4.29-2.61 5.23-5.1 5.51.4.34.75 1 .75 2.02V22c0 .29.2.63.76.52A11.1 11.1 0 0 0 12 .9Z",
  );
  icon.append(path);
  github.append(icon);

  tools.append(languageLabel, language, github);
  header.append(tools);
  document.body.prepend(header);
})();
