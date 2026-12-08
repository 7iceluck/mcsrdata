const slots = ["1","2","3","4","5","6","7","8","9","offhand","topleft"];

let itemCategories = [];
const itemDefinitions = new Map();
let itemCategoriesReady;

const table = document.getElementById("hotbar-table");
const palette = document.getElementById("item-palette");
const search = document.getElementById("item-search");
const storageKey = "mcsr-hotbar-layout-v1";
const layoutsStorageKey = "mcsr-hotbar-layouts-v1";
const layoutNoteInput = document.getElementById("layout-note");
let draggedTableItem = null;
let rightDrag = null;
let readOnlyLayout = false;
let localLayouts = [];
let activeLocalId = null;
const layoutNameInput = document.getElementById("layout-name");
const copyBuiltinButton = document.getElementById("copy-builtin");
const deleteTableButton = document.getElementById("delete-table");
const editRowButton = document.getElementById("edit-row-mode");

function normalizeItem(item) {
  const id = typeof item === "string" ? item : Array.isArray(item) ? item[0] : null;
  if (typeof id !== "string" || !id) return null;
  const definition = itemDefinitions.get(id);
  if (definition) return definition;
  if (typeof item === "string") return [id, id, `/assets/img/item/${id}.png`];

  const [, name, source, overridePath] = item;
  let imagePath = overridePath || source;
  if (imagePath && imagePath.startsWith("/img/")) {
    imagePath = `/assets${imagePath}`;
  } else if (imagePath && imagePath.startsWith("../img/")) {
    imagePath = imagePath.replace("../img/", "/assets/img/");
  } else if (imagePath && !imagePath.startsWith("/")) {
    imagePath = `/assets/img/${imagePath}/${id}.png`;
  }
  return [id, name || id, imagePath || `/assets/img/item/${id}.png`];
}

function isExportedRow(row) {
  return Array.isArray(row)
    && row.length === 2
    && row.every((zone) =>
      Array.isArray(zone)
      && zone.length === slots.length
      && zone.every((id) => id === null || typeof id === "string")
    );
}

function makeItemElement(item, isPalette) {
  const [id, name, imagePath] = normalizeItem(item);
  const element = document.createElement(isPalette ? "button" : "div");
  element.className = isPalette ? "palette-item" : "drop-item";
  if (isPalette) element.type = "button";
  element.draggable = true;
  element.dataset.itemId = id;
  element.dataset.itemName = name;
  element.dataset.itemImagePath = imagePath;
  element.title = name;
  element.setAttribute("aria-label", name);
  const image = document.createElement("img");
  image.alt = "";
  image.src = imagePath;
  element.appendChild(image);
  return element;
}

async function loadItemCategories() {
  const response = await fetch("../../data/hotbar/item-categories.json");
  if (!response.ok) throw new Error("Item categories could not be loaded.");
  itemCategories = await response.json();
  itemCategories.forEach((category) => {
    const section = document.createElement("section");
    section.className = "item-category";
    const heading = document.createElement("h3");
    heading.className = "item-category-title";
    heading.textContent = category.name;
    const itemGrid = document.createElement("div");
    itemGrid.className = "item-category-grid";
    category.items.forEach((item) => {
      itemDefinitions.set(item[0], item);
      const element = makeItemElement(item, true);
      element.addEventListener("dragstart", (event) => {
        document.body.classList.add("drag-active");
        event.dataTransfer.effectAllowed = "copy";
        event.dataTransfer.setData("text/plain", JSON.stringify(item));
      });
      element.addEventListener("dragend", () => {
        document.body.classList.remove("drag-active");
      });
      itemGrid.appendChild(element);
    });
    section.append(heading, itemGrid);
    palette.appendChild(section);
  });
}

itemCategoriesReady = loadItemCategories().catch((error) => {
  const message = document.createElement("p");
  message.className = "section-intro";
  message.textContent = error.message;
  palette.appendChild(message);
});

search.addEventListener("input", () => {
  const query = search.value.trim().toLowerCase();
  palette.querySelectorAll(".palette-item").forEach((element) => {
    element.hidden =
      !element.dataset.itemName.toLowerCase().includes(query) &&
      !(element.getAttribute("aria-label") || "").toLowerCase().includes(query);
  });
  palette.querySelectorAll(".item-category").forEach((section) => {
    section.hidden = !section.querySelector(".palette-item:not([hidden])");
  });
});

palette.addEventListener("dragover", (event) => {
  if (draggedTableItem) event.preventDefault();
});
palette.addEventListener("drop", (event) => {
  if (!draggedTableItem) return;
  event.preventDefault();
  const sourceZone = draggedTableItem.parentElement;
  draggedTableItem.remove();
  syncSecondaryVisibility(sourceZone);
  draggedTableItem = null;
  saveState();
});

function getCurrentConfig() {
  const keys = [...table.querySelectorAll(".key-input")].map((input) => input.value);
  const layoutName = layoutNameInput.value.trim() || "new layout";
  const description = layoutNoteInput.value;
  const rowNames = [...table.querySelectorAll(".layout-row")].map((row) =>
    row.querySelector(".layout-name")?.value || "1"
  );
  const rowColors = [...table.querySelectorAll(".layout-row")].map((row) =>
    row.dataset.rowColor || "none"
  );
  const rows = [...table.querySelectorAll(".layout-row")].map((row) =>
    [...row.querySelectorAll(".drop-cell")].map((cell) => {
      const serializeZone = (selector) => {
        const item = cell.querySelector(`${selector} .drop-item`);
        return item
          ? [item.dataset.itemId, item.dataset.itemName, item.dataset.itemImagePath]
          : null;
      };
      return {
        main: serializeZone(".slot-main"),
        secondary: serializeZone(".slot-secondary"),
      };
    })
  );
  return { layoutName, description, keys, rowNames, rowColors, rows };
}

function saveState() {
  if (readOnlyLayout || !activeLocalId) return;
  const layout = localLayouts.find((item) => item.id === activeLocalId);
  if (!layout) return;
  layout.config = getCurrentConfig();
  localStorage.setItem(layoutsStorageKey, JSON.stringify(localLayouts));
  localStorage.setItem(storageKey, JSON.stringify(layout.config));
  renderLocalLayouts();
}

function setDragData(event, element) {
  const item = [element.dataset.itemId, element.dataset.itemName, element.dataset.itemImagePath];
  event.dataTransfer.effectAllowed = "copyMove";
  event.dataTransfer.setData("text/plain", JSON.stringify(item));
  event.dataTransfer.setData("application/x-hotbar-cell", "true");
}

function bindPlacedItem(element) {
  element.addEventListener("mousedown", (event) => {
    if (event.button !== 2 || readOnlyLayout) return;
    event.preventDefault();
    const preview = element.cloneNode(true);
    preview.classList.add("drop-copy-preview");
    preview.draggable = false;
    preview.setAttribute("aria-hidden", "true");
    document.body.appendChild(preview);
    rightDrag = {
      item: [element.dataset.itemId, element.dataset.itemName, element.dataset.itemImagePath],
      sourceZone: element.parentElement,
      preview,
      targetZone: null,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    document.body.classList.add("drag-active");
    updateRightDrag(event);
  });
  element.addEventListener("dragstart", (event) => {
    if (readOnlyLayout) {
      event.preventDefault();
      return;
    }
    element.classList.add("dragging");
    draggedTableItem = element;
    document.body.classList.add("drag-active");
    setDragData(event, element);
  });
  element.addEventListener("dragend", () => {
    element.classList.remove("dragging");
    draggedTableItem = null;
    document.body.classList.remove("drag-active");
  });
}

function updateRightDrag(event) {
  if (!rightDrag) return;
  rightDrag.preview.style.left = `${event.clientX}px`;
  rightDrag.preview.style.top = `${event.clientY}px`;
  if (!rightDrag.moved && Math.hypot(event.clientX - rightDrag.startX, event.clientY - rightDrag.startY) >= 4) {
    rightDrag.moved = true;
  }
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".slot-main, .slot-secondary");
  const targetZone = target && table.contains(target) ? target : null;
  if (rightDrag.targetZone !== targetZone) {
    rightDrag.targetZone?.classList.remove("drop-hover");
    targetZone?.classList.add("drop-hover");
    rightDrag.targetZone = targetZone;
  }
}

function finishRightDrag(event) {
  if (!rightDrag || event.button !== 2) return;
  updateRightDrag(event);
  const drag = rightDrag;
  rightDrag = null;
  drag.targetZone?.classList.remove("drop-hover");
  drag.preview.remove();
  document.body.classList.remove("drag-active");
  if (!drag.moved || !drag.targetZone || drag.targetZone === drag.sourceZone || readOnlyLayout) return;

  drag.targetZone.querySelector(":scope > .drop-item")?.remove();
  const copy = makeItemElement(drag.item, false);
  drag.targetZone.appendChild(copy);
  bindPlacedItem(copy);
  syncSecondaryVisibility(drag.targetZone);
  saveState();
}

document.addEventListener("mousemove", updateRightDrag);
document.addEventListener("mouseup", finishRightDrag);
table.addEventListener("contextmenu", (event) => {
  if (event.button === 2) event.preventDefault();
});

function syncSecondaryVisibility(zone) {
  if (zone.classList.contains("slot-secondary")) {
    zone.classList.toggle("occupied", Boolean(zone.querySelector(".drop-item")));
  }
}

function setupDropCell(cell) {
  if (!cell.querySelector(".slot-main")) {
    const main = document.createElement("div");
    main.className = "slot-main";
    main.dataset.zone = "main";
    const secondary = document.createElement("div");
    secondary.className = "slot-secondary";
    secondary.dataset.zone = "secondary";
    cell.append(main, secondary);
  }

  cell.querySelectorAll(".slot-secondary").forEach(syncSecondaryVisibility);

  cell.querySelectorAll(".slot-main, .slot-secondary").forEach((zone) => {
    zone.addEventListener("dragover", (event) => {
      if (readOnlyLayout) return;
      event.preventDefault();
      const moving = event.dataTransfer.types.includes("application/x-hotbar-cell");
      event.dataTransfer.dropEffect = moving ? "move" : "copy";
      zone.classList.add("drop-hover");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("drop-hover"));
    zone.addEventListener("drop", (event) => {
      if (readOnlyLayout) return;
      event.preventDefault();
      event.stopPropagation();
      zone.classList.remove("drop-hover");
      let item;
      try { item = JSON.parse(event.dataTransfer.getData("text/plain")); }
      catch { return; }
      if (!Array.isArray(item) || item.length < 3) return;

      if (draggedTableItem && event.dataTransfer.types.includes("application/x-hotbar-cell")) {
        if (draggedTableItem.parentElement === zone) return;
        const targetItem = zone.querySelector(":scope > .drop-item");
        const sourceZone = draggedTableItem.parentElement;
        if (targetItem) {
          sourceZone.appendChild(targetItem);
          zone.appendChild(draggedTableItem);
        } else {
          zone.appendChild(draggedTableItem);
        }
        syncSecondaryVisibility(sourceZone);
        syncSecondaryVisibility(zone);
        draggedTableItem = null;
      } else {
        zone.querySelector(".drop-item")?.remove();
        zone.appendChild(makeItemElement(item, false));
        bindPlacedItem(zone.lastElementChild);
      }
      if (zone.classList.contains("slot-secondary")) syncSecondaryVisibility(zone);
      saveState();
    });
    zone.addEventListener("dblclick", () => {
      zone.querySelector(".drop-item")?.remove();
      syncSecondaryVisibility(zone);
      saveState();
    });
  });
}

function bindDropCell(cell) {
  setupDropCell(cell);
}

function renumberRows() {
  const rows = [...table.querySelectorAll(".layout-row")];
  rows.forEach((row, index) => {
    row.dataset.layoutRow = String(index + 1);
  });
  table.querySelectorAll('[data-row-action="copy-next"]').forEach((button) => {
    const row = button.closest("tr");
    button.disabled = row.id === "key-row" || row === rows[rows.length - 1];
  });
}

function addRowActionButtons(row) {
  const header = row.cells[0];
  const wrapper = header.querySelector(".row-name-wrap") || header;
  const buttons = document.createElement("div");
  buttons.className = "row-action-buttons";
  buttons.setAttribute("aria-label", "Edit row actions");
  [
    ["insert", "↓", "Insert row below"],
    ["copy-next", "⧉", "Copy items to next row"],
    ["clear", "×", "Clear row"],
    ["delete", "🗑", "Delete row"],
  ].forEach(([action, symbol, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "row-action-button";
    button.dataset.rowAction = action;
    button.textContent = symbol;
    button.title = label;
    button.setAttribute("aria-label", label);
    if (row.id === "key-row" && action === "delete") button.disabled = true;
    buttons.appendChild(button);
  });
  wrapper.appendChild(buttons);
}

function handleRowAction(button) {
  const row = button.closest("tr");
  const action = button.dataset.rowAction;
  if (action === "insert") {
    const inserted = addLayoutRow();
    row.after(inserted);
    renumberRows();
  } else if (action === "copy-next" && row.id !== "key-row") {
    const nextRow = row.nextElementSibling;
    if (!nextRow?.classList.contains("layout-row")) return;
    const sourceCells = [...row.querySelectorAll(".drop-cell")];
    const targetCells = [...nextRow.querySelectorAll(".drop-cell")];
    sourceCells.forEach((sourceCell, index) => {
      [".slot-main", ".slot-secondary"].forEach((selector) => {
        const sourceItem = sourceCell.querySelector(`${selector} > .drop-item`);
        const targetZone = targetCells[index].querySelector(selector);
        targetZone.replaceChildren();
        if (sourceItem) {
          const item = makeItemElement([
            sourceItem.dataset.itemId,
            sourceItem.dataset.itemName,
            sourceItem.dataset.itemImagePath,
          ], false);
          targetZone.appendChild(item);
          bindPlacedItem(item);
        }
        syncSecondaryVisibility(targetZone);
      });
    });
  } else if (action === "clear") {
    if (row.id === "key-row") {
      row.querySelectorAll(".key-input").forEach((input) => { input.value = ""; });
    } else {
      row.querySelectorAll(".drop-item").forEach((item) => item.remove());
      row.querySelectorAll(".slot-secondary").forEach(syncSecondaryVisibility);
    }
  } else if (action === "delete" && row.id !== "key-row") {
    row.remove();
    renumberRows();
  }
  saveState();
}

function bindLayoutName(input) {
  input.addEventListener("input", saveState);
  input.addEventListener("blur", () => {
    if (!input.value.trim()) input.value = "UNTITLED";
    saveState();
  });
}

function applyRowColor(row, color) {
  row.classList.remove("row-green", "row-red", "row-purple");
  if (color === "green" || color === "red" || color === "purple") {
    row.classList.add(`row-${color}`);
  }
}

function updateRowColorButtons(row, color) {
  row.dataset.rowColor = color;
  row.querySelectorAll(".row-color-button").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.color === color));
  });
}

function bindRowColorButton(button) {
  button.addEventListener("click", () => {
    if (readOnlyLayout) return;
    const row = button.closest(".layout-row");
    const color = button.dataset.color;
    applyRowColor(row, row.dataset.rowColor === color ? "none" : color);
    updateRowColorButtons(row, row.dataset.rowColor === color ? "none" : color);
    saveState();
  });
}

function nextLayoutName() {
  let highest = 0;
  table.querySelectorAll(".layout-name").forEach((input) => {
    const match = /^NEW\s+(\d+)$/i.exec(input.value.trim());
    if (match) highest = Math.max(highest, Number(match[1]));
  });
  return `NEW ${highest + 1}`;
}

function addLayoutRow(itemsInRow, rowName, rowColor = "none") {
  const row = document.createElement("tr");
  row.className = "layout-row";
  const label = document.createElement("th");
  label.className = "row-label layout-number";
  label.scope = "row";
  const wrap = document.createElement("div");
  wrap.className = "row-name-wrap";
  const nameInput = document.createElement("textarea");
  nameInput.className = "layout-name";
  nameInput.rows = 2;
  nameInput.value = rowName || nextLayoutName();
  nameInput.setAttribute("aria-label", "Layout row name");
  bindLayoutName(nameInput);
  const colorButtons = document.createElement("div");
  colorButtons.className = "row-color-buttons";
  colorButtons.setAttribute("aria-label", "Layout row color");
  [["green","Overworld"],["red","Nether"],["purple","End"]].forEach(([color,name]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `row-color-button ${color}`;
    button.dataset.color = color;
    button.title = name;
    button.setAttribute("aria-label", `Set ${name} color`);
    bindRowColorButton(button);
    colorButtons.appendChild(button);
  });
  wrap.append(nameInput, colorButtons);
  label.appendChild(wrap);
  row.appendChild(label);
  addRowActionButtons(row);
  applyRowColor(row, rowColor);
  updateRowColorButtons(row, rowColor);
  slots.forEach((slot) => {
    const cell = document.createElement("td");
    cell.className = "drop-cell";
    cell.tabIndex = 0;
    cell.dataset.slot = slot;
    bindDropCell(cell);
    row.appendChild(cell);
  });
  table.tBodies[0].appendChild(row);
  renumberRows();
  if (isExportedRow(itemsInRow)) {
    const [mainItems, secondaryItems] = itemsInRow;
    itemsInRow = slots.map((_, index) => ({
      main: normalizeItem(mainItems[index]),
      secondary: normalizeItem(secondaryItems[index]),
    }));
  }
  if (Array.isArray(itemsInRow)) {
    itemsInRow.forEach((item, index) => {
      const cell = row.querySelectorAll(".drop-cell")[index];
      if (!item) return;
      if (Array.isArray(item)) {
        const main = cell.querySelector(".slot-main");
        main.appendChild(makeItemElement(normalizeItem(item), false));
        bindPlacedItem(main.lastElementChild);
      } else {
        [["main", item.main], ["secondary", item.secondary]].forEach(([zoneName, zoneItem]) => {
          if (!zoneItem) return;
          const zone = cell.querySelector(`.slot-${zoneName === "main" ? "main" : "secondary"}`);
          zone.appendChild(makeItemElement(normalizeItem(zoneItem), false));
          bindPlacedItem(zone.lastElementChild);
          syncSecondaryVisibility(zone);
        });
      }
    });
  }
  return row;
}

document.querySelectorAll(".drop-cell").forEach(bindDropCell);
document.querySelectorAll(".layout-name").forEach(bindLayoutName);
document.querySelectorAll(".row-color-button").forEach(bindRowColorButton);
table.querySelectorAll("tbody tr").forEach(addRowActionButtons);
renumberRows();

editRowButton.addEventListener("click", () => {
  if (readOnlyLayout) return;
  const editing = table.classList.toggle("row-edit-mode");
  editRowButton.textContent = editing ? "Done Editing" : "Edit Row";
  editRowButton.setAttribute("aria-pressed", String(editing));
});
table.addEventListener("click", (event) => {
  const button = event.target.closest(".row-action-button");
  if (!button || button.disabled || !table.classList.contains("row-edit-mode") || readOnlyLayout) return;
  handleRowAction(button);
});

function resetDeleteTableButton() {
  deleteTableButton.textContent = "Delete Table";
  deleteTableButton.classList.remove("confirm");
  deleteTableButton.dataset.confirm = "false";
}

deleteTableButton.addEventListener("click", async () => {
  if (readOnlyLayout || !activeLocalId) return;
  if (deleteTableButton.dataset.confirm !== "true") {
    deleteTableButton.textContent = "Click Again";
    deleteTableButton.classList.add("confirm");
    deleteTableButton.dataset.confirm = "true";
    return;
  }
  resetDeleteTableButton();
  localLayouts = localLayouts.filter((item) => item.id !== activeLocalId);
  localStorage.setItem(layoutsStorageKey, JSON.stringify(localLayouts));
  localStorage.removeItem(storageKey);
  if (localLayouts.length) {
    activateLocalLayout(localLayouts[0].id);
  } else {
    const template = await getBasicTemplate();
    const id = createLocalLayout(template.layoutName || "new layout", template);
    activateLocalLayout(id);
  }
});

table.querySelectorAll(".key-input").forEach((input) => {
  input.addEventListener("input", () => {
    if (readOnlyLayout) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    input.value = input.value.toUpperCase();
    input.setSelectionRange(start, end);
    saveState();
  });
});

layoutNameInput.addEventListener("input", saveState);
layoutNoteInput.addEventListener("input", saveState);

function setReadOnlyLayout(enabled) {
  readOnlyLayout = enabled;
  table.classList.toggle("read-only-layout", enabled);
  if (enabled) {
    table.classList.remove("row-edit-mode");
    editRowButton.textContent = "Edit Row";
    editRowButton.setAttribute("aria-pressed", "false");
  }
  layoutNameInput.disabled = enabled;
  layoutNoteInput.disabled = enabled;
  table.querySelectorAll(".key-input, .layout-name, .row-color-button").forEach((input) => {
    input.disabled = enabled;
  });
  editRowButton.hidden = enabled;
  deleteTableButton.hidden = enabled;
  document.getElementById("upload-layout").hidden = enabled;
  copyBuiltinButton.hidden = !enabled;
}

function loadLayoutConfig(config) {
  table.querySelectorAll(".layout-row").forEach((row) => row.remove());
  table.querySelectorAll(".slot-main, .slot-secondary").forEach((zone) => zone.replaceChildren());
  table.querySelectorAll(".key-input").forEach((input, index) => {
    input.value = Array.isArray(config.keys) ? String(config.keys[index] || "").toUpperCase() : "";
  });
  layoutNameInput.value = config.layoutName || "new layout";
  layoutNoteInput.value = typeof config.description === "string" ? config.description : "";
  (Array.isArray(config.rows) ? config.rows : []).forEach((rowItems, index) => {
    const rowName = Array.isArray(config.rowNames)
      ? (config.rowNames[index] || `NEW ${index + 1}`)
      : (index === 0 ? "1" : `NEW ${index + 1}`);
    const rowColor = Array.isArray(config.rowColors)
      ? (config.rowColors[index] || "none")
      : "none";
    addLayoutRow(rowItems, rowName, rowColor);
  });
  if (!table.querySelector(".layout-row")) addLayoutRow();
  renumberRows();
  table.querySelectorAll(".slot-secondary").forEach(syncSecondaryVisibility);
}

function exportLayout() {
  const config = getCurrentConfig();
  const layoutName = config.layoutName;
  const exportedConfig = {
    ...config,
    rows: config.rows.map((row) => [
      row.map((cell) => cell.main?.[0] || null),
      row.map((cell) => cell.secondary?.[0] || null),
    ]),
  };
  const blob = new Blob([JSON.stringify(exportedConfig, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeName = layoutName.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "layout";
  link.href = url;
  link.download = `${safeName}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

document.getElementById("export-layout").addEventListener("click", exportLayout);

function normalizeUploadedConfig(config) {
  if (!config || typeof config !== "object" || !Array.isArray(config.rows)) {
    throw new Error("Invalid layout JSON.");
  }
  if (!Array.isArray(config.keys)) config.keys = Array(11).fill("");
  if (!Array.isArray(config.rowNames)) config.rowNames = config.rows.map((_, index) => index === 0 ? "1" : `NEW ${index}`);
  if (!Array.isArray(config.rowColors)) config.rowColors = config.rows.map(() => "none");
  config.layoutName = typeof config.layoutName === "string" && config.layoutName.trim()
    ? config.layoutName
    : "uploaded layout";
  config.description = typeof config.description === "string" ? config.description : "";
  return config;
}

async function importLayoutFile(file, destination) {
  if (!file || (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json")) {
    throw new Error("Choose a JSON layout file.");
  }
  const config = normalizeUploadedConfig(JSON.parse(await file.text()));
  if (destination === "replace" && !readOnlyLayout && activeLocalId) {
    const layout = localLayouts.find((item) => item.id === activeLocalId);
    if (!layout) throw new Error("The current layout could not be found.");
    layout.config = structuredClone(config);
    resetDeleteTableButton();
    activateLocalLayout(layout.id);
    return;
  }
  const id = createLocalLayout(config.layoutName, config);
  activateLocalLayout(id);
}

document.getElementById("upload-layout").addEventListener("click", () => {
  document.getElementById("upload-file").click();
});

document.getElementById("upload-new-layout").addEventListener("click", () => {
  document.getElementById("new-layout-file").click();
});

function bindUploadInput(input, destination) {
  input.addEventListener("change", async () => {
    try {
      await importLayoutFile(input.files[0], destination);
    } catch (error) {
      alert(error.message);
    } finally {
      input.value = "";
    }
  });
}

bindUploadInput(document.getElementById("upload-file"), "replace");
bindUploadInput(document.getElementById("new-layout-file"), "new");

const tableScroll = document.querySelector(".hotbar-table-scroll");
tableScroll.addEventListener("dragover", (event) => {
  if (event.dataTransfer.types.includes("Files")) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    tableScroll.classList.add("file-drop-hover");
  }
}, true);
tableScroll.addEventListener("dragleave", (event) => {
  if (!tableScroll.contains(event.relatedTarget)) tableScroll.classList.remove("file-drop-hover");
});
tableScroll.addEventListener("drop", async (event) => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  event.stopPropagation();
  tableScroll.classList.remove("file-drop-hover");
  try {
    await importLayoutFile(event.dataTransfer.files[0], "replace");
  } catch (error) {
    alert(error.message);
  }
}, true);

const builtinPanel = document.querySelector(".builtin-panel");
builtinPanel.addEventListener("dragover", (event) => {
  if (event.dataTransfer.types.includes("Files")) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    builtinPanel.classList.add("drop-hover");
  }
});
builtinPanel.addEventListener("dragleave", (event) => {
  if (!builtinPanel.contains(event.relatedTarget)) builtinPanel.classList.remove("drop-hover");
});
builtinPanel.addEventListener("drop", async (event) => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  event.stopPropagation();
  builtinPanel.classList.remove("drop-hover");
  try {
    await importLayoutFile(event.dataTransfer.files[0], "new");
  } catch (error) {
    alert(error.message);
  }
});

copyBuiltinButton.addEventListener("click", () => {
  const copiedConfig = getCurrentConfig();
  const id = createLocalLayout(copiedConfig.layoutName);
  localLayouts.find((item) => item.id === id).config = copiedConfig;
  localStorage.setItem(layoutsStorageKey, JSON.stringify(localLayouts));
  activeLocalId = id;
  resetDeleteTableButton();
  setReadOnlyLayout(false);
  loadLayoutConfig(copiedConfig);
  renderLocalLayouts();
});

async function loadBuiltins() {
  const list = document.getElementById("builtin-list");
  try {
    await itemCategoriesReady;
    const manifestResponse = await fetch("../../data/hotbar/manifest.json");
    if (!manifestResponse.ok) throw new Error("Built-in layout manifest not found.");
    const playerLayouts = await manifestResponse.json();
    const templates = [
      { name: "Basic Template", file: "basic-template.json" },
      { name: "100% Template", file: "100-template.json" },
    ];
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const categoryOf = (name) => {
      const firstCharacter = [...name.trim()][0] || "";
      if (/\p{N}/u.test(firstCharacter)) return 0;
      if (/\p{L}/u.test(firstCharacter)) return 1;
      return 2;
    };
    playerLayouts.sort((left, right) =>
      categoryOf(left.name) - categoryOf(right.name)
      || collator.compare(left.name, right.name)
      || left.file.localeCompare(right.file)
    );
    const manifest = [...templates, ...playerLayouts];
    for (const entry of manifest) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "builtin-button";
      button.textContent = entry.name;
      button.addEventListener("click", async () => {
        const filePath = entry.file.split("/").map(encodeURIComponent).join("/");
        const response = await fetch(`../../data/hotbar/${filePath}`);
        if (!response.ok) throw new Error(`Could not load ${entry.name}.`);
        const config = await response.json();
        resetDeleteTableButton();
        setReadOnlyLayout(true);
        loadLayoutConfig(config);
        list.querySelectorAll(".builtin-button").forEach((candidate) => candidate.classList.remove("active"));
        button.classList.add("active");
      });
      list.appendChild(button);
    }
  } catch (error) {
    const message = document.createElement("p");
    message.className = "section-intro";
    message.textContent = error.message;
    list.appendChild(message);
  }
}

function makeId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `layout-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function blankConfig(name = "new layout") {
  return {
    layoutName: name,
    description: "",
    keys: Array(11).fill(""),
    rowNames: ["ocean OW","land OW","nether terrain","into fort","blaze bed","blaze tnt","cleared spawner","measure split","to coords","strong hold","zero"],
    rowColors: ["green","green","red","red","red","red","red","green","green","purple","purple"],
    rows: Array.from({ length: 11 }, () =>
      Array.from({ length: 11 }, () => ({ main: null, secondary: null }))
    ),
  };
}

let basicTemplatePromise = null;
function getBasicTemplate() {
  if (!basicTemplatePromise) {
    basicTemplatePromise = fetch("../../data/hotbar/basic-template.json")
      .then((response) => {
        if (!response.ok) throw new Error("Basic template not found.");
        return response.json();
      })
      .catch(() => blankConfig());
  }
  return basicTemplatePromise;
}

function createLocalLayout(name, config) {
  let number = localLayouts.length + 1;
  let layoutName = name || `new layout ${number}`;
  const id = makeId();
  const nextConfig = config ? structuredClone(config) : blankConfig(layoutName);
  nextConfig.layoutName = layoutName;
  localLayouts.push({ id, config: nextConfig });
  localStorage.setItem(layoutsStorageKey, JSON.stringify(localLayouts));
  return id;
}

function activateLocalLayout(id) {
  const layout = localLayouts.find((item) => item.id === id);
  if (!layout) return;
  activeLocalId = id;
  setReadOnlyLayout(false);
  loadLayoutConfig(layout.config);
  document.querySelectorAll("#builtin-list .builtin-button").forEach((button) => button.classList.remove("active"));
  renderLocalLayouts();
  localStorage.setItem(storageKey, JSON.stringify(layout.config));
}

function renderLocalLayouts() {
  const list = document.getElementById("local-list");
  list.replaceChildren();
  localLayouts.forEach((layout) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "builtin-button";
    button.textContent = layout.config.layoutName || "new layout";
    if (layout.id === activeLocalId) button.classList.add("active");
    button.addEventListener("click", () => activateLocalLayout(layout.id));
    list.appendChild(button);
  });
}

document.getElementById("new-local-layout").addEventListener("click", async () => {
  const template = await getBasicTemplate();
  const id = createLocalLayout(template.layoutName || "new layout", template);
  activateLocalLayout(id);
});

try {
  const savedLayouts = JSON.parse(localStorage.getItem(layoutsStorageKey) || "[]");
  if (Array.isArray(savedLayouts)) localLayouts = savedLayouts;
} catch {
  localLayouts = [];
  localStorage.removeItem(layoutsStorageKey);
}

async function initializeLocalLayouts() {
  await itemCategoriesReady;
  if (!localLayouts.length) {
    const legacy = localStorage.getItem(storageKey);
    if (legacy) {
      try {
        localLayouts = [{ id: makeId(), config: JSON.parse(legacy) }];
        localStorage.setItem(layoutsStorageKey, JSON.stringify(localLayouts));
      } catch {
        localLayouts = [];
      }
    }
  }
  if (!localLayouts.length) {
    const template = await getBasicTemplate();
    const id = createLocalLayout(template.layoutName || "new layout", template);
    activeLocalId = id;
  }
  if (!activeLocalId) activeLocalId = localLayouts[0].id;
  activateLocalLayout(activeLocalId);
}

initializeLocalLayouts();

loadBuiltins();
