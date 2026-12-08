(() => {
  const languageKey = "mcsrdata-language";
  const textRecords = new WeakMap();
  const attributeRecords = new WeakMap();
  let activeLanguage = "en";
  let languageRequest = 0;
  let replacements = [];

  function makeReplacements(entries) {
    return Object.entries(entries)
      .filter(([source, target]) => source && typeof target === "string")
      .sort(([left], [right]) => right.length - left.length)
      .map(([source, target]) => {
        const escaped = source
          .split(/\s+/)
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("\\s+");
        const startsWithWord = /^[A-Za-z0-9]/.test(source);
        const endsWithWord = /[A-Za-z0-9]$/.test(source);
        return {
          pattern: new RegExp(
            `${startsWithWord ? "\\b" : ""}${escaped}${endsWithWord ? "\\b" : ""}`,
            "g",
          ),
          target,
        };
      });
  }

  function translateValue(value) {
    return replacements.reduce(
      (translated, replacement) =>
        translated.replace(replacement.pattern, replacement.target),
      value,
    );
  }

  function translateTextNode(node, forceSource = false) {
    const parent = node.parentElement;
    if (
      !parent ||
      /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|CODE|PRE|SAMP)$/i.test(parent.tagName) ||
      parent.isContentEditable
    ) {
      return;
    }

    const record = textRecords.get(node);
    if (record && !forceSource && node.nodeValue === record.translated) return;
    const source = record && forceSource ? record.source : node.nodeValue;
    const leading = source.match(/^\s*/)[0];
    const trailing = source.match(/\s*$/)[0];
    const content = source.slice(leading.length, source.length - trailing.length);
    const translated =
      leading + translateValue(content) + (trailing && trailing !== source ? trailing : "");

    textRecords.set(node, { source, translated });
    if (node.nodeValue !== translated) node.nodeValue = translated;
  }

  function translateAttribute(element, attribute, forceSource = false) {
    let records = attributeRecords.get(element);
    if (!records) {
      records = new Map();
      attributeRecords.set(element, records);
    }

    const current = element.getAttribute(attribute);
    const record = records.get(attribute);
    if (record && !forceSource && current === record.translated) return;
    const source = record && forceSource ? record.source : current;
    if (source === null) return;
    const translated = translateValue(source);
    records.set(attribute, { source, translated });
    if (current !== translated) element.setAttribute(attribute, translated);
  }

  function translateTree(root, forceSource) {
    const textWalker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode = textWalker.nextNode())) {
      translateTextNode(textNode, forceSource);
    }

    const elements = [];
    if (root.nodeType === Node.ELEMENT_NODE) elements.push(root);
    elements.push(...root.querySelectorAll("[title], [aria-label], [placeholder], [alt]"));
    elements.forEach((element) => {
      ["title", "aria-label", "placeholder", "alt"].forEach((attribute) => {
        if (element.hasAttribute(attribute)) {
          translateAttribute(element, attribute, forceSource);
        }
      });
    });
  }

  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.type === "characterData") {
        translateTextNode(mutation.target);
      } else if (mutation.type === "attributes") {
        translateAttribute(mutation.target, mutation.attributeName);
      } else {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            translateTree(node, false);
          } else if (node.nodeType === Node.TEXT_NODE) {
            translateTextNode(node);
          }
        });
      }
    });
  });

  async function setLanguage(language) {
    const request = ++languageRequest;
    let entries = {};
    if (language === "zh-CN") {
      const script = document.querySelector('script[src$="/assets/js/i18n.js"]');
      if (!script) throw new Error("The localization script could not be found.");
      const localeUrl = new URL("../lang/zh-CN.json", script.src);
      const response = await fetch(localeUrl);
      if (!response.ok) {
        throw new Error(`Could not load Chinese translations (HTTP ${response.status}).`);
      }
      const locale = await response.json();
      if (!locale.translations || typeof locale.translations !== "object") {
        throw new Error("The Chinese translation file has an invalid format.");
      }
      entries = locale.translations;
    } else if (language !== "en") {
      throw new Error(`Unsupported language: ${language}`);
    }

    if (request !== languageRequest) return;
    replacements = makeReplacements(entries);
    activeLanguage = language;
    document.documentElement.lang = language;
    translateTree(document.documentElement, true);
    const layoutName = document.getElementById("layout-name");
    if (layoutName && ["new layout", "新布局"].includes(layoutName.value)) {
      layoutName.value = translateValue("new layout");
    }

    try {
      localStorage.setItem(languageKey, language);
    } catch (error) {
      console.error("Could not save the selected language.", error);
    }
  }

  const languageSelector = document.getElementById("site-language");
  let preferredLanguage = "en";
  try {
    if (localStorage.getItem(languageKey) === "zh-CN") {
      preferredLanguage = "zh-CN";
    }
  } catch (error) {
    console.error("Could not read the saved language.", error);
  }

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["title", "aria-label", "placeholder", "alt"],
    characterData: true,
    childList: true,
    subtree: true,
  });

  languageSelector.value = preferredLanguage;
  languageSelector.addEventListener("change", () => {
    setLanguage(languageSelector.value).catch((error) => {
      console.error(error);
      languageSelector.value = activeLanguage;
    });
  });
  setLanguage(preferredLanguage).catch((error) => {
    console.error(error);
    languageSelector.value = "en";
  });

  window.MCSRDataI18n = { setLanguage, translate: translateValue };
})();