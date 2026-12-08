function setMinecraftItemIcon(image, itemId) {
  const sources = [
    `/assets/img/item/${itemId}.png`,
    `/assets/img/block/${itemId}.png`,
    `/assets/img/item/${itemId}_standby.png`,
    `/assets/img/block/${itemId}_side.png`,
    `/assets/img/block/${itemId}_top.png`,
  ];
  let sourceIndex = 0;

  image.addEventListener("error", () => {
    sourceIndex += 1;
    if (sourceIndex < sources.length) {
      image.src = sources[sourceIndex];
      return;
    }

    const placeholder = document.createElement("span");
    placeholder.className = "item-icon item-icon-placeholder";
    placeholder.textContent = "◇";
    placeholder.setAttribute("aria-hidden", "true");
    image.replaceWith(placeholder);
  });

  image.src = sources[sourceIndex];
}

window.setMinecraftItemIcon = setMinecraftItemIcon;
