// Both pages read the same collection. Older profiles stored one unnamed list.
(function exposeBirdLists(root) {
  function read(value) {
    const items = Array.isArray(value?.lists) ? value.lists : [
      { ...value, name: "Life List", id: "life" }
    ];
    const lists = [];
    for (const item of items) {
      if (typeof item?.id !== "string" || !item.id || lists.some(list => list.id === item.id)
          || typeof item.name !== "string" || !item.name.trim() || !Array.isArray(item.species)) continue;
      const species = [...new Set(item.species.filter(s => typeof s === "string")
        .map(s => s.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean))];
      if (!species.length) continue;
      lists.push({
        id: item.id,
        name: item.name.trim(),
        fileName: typeof item.fileName === "string" ? item.fileName : "",
        source: typeof item.source === "string" ? item.source : "",
        importedAt: typeof item.importedAt === "string" ? item.importedAt : "",
        species,
        displayNames: Array.isArray(item.displayNames) ? item.displayNames.map(String).filter(Boolean) : species
      });
    }
    const id = Array.isArray(value?.lists) ? value.activeId : "life";
    const activeId = lists.some(list => list.id === id) ? id : "";
    return { lists, activeId, missingOnly: Boolean(activeId && value?.missingOnly === true) };
  }

  function uniqueName(lists, base) {
    let name = base;
    for (let i = 2; lists.some(list => list.name.toLowerCase() === name.toLowerCase()); i++) {
      name = base + " (" + i + ")";
    }
    return name;
  }

  // Keep separate checklists separate, even if two devices used the same name.
  function combine(local, account, newId) {
    const lists = [...local.lists];
    for (const item of account.lists) {
      const aliases = new Set(item.species);
      if (lists.some(list => list.name === item.name && list.species.length === aliases.size
          && list.species.every(alias => aliases.has(alias)))) continue;
      const id = lists.some(list => list.id === item.id) ? newId() : item.id;
      lists.push({ ...item, id, name: uniqueName(lists, item.name) });
    }
    return { ...local, lists };
  }

  root.BirdLists = { read, uniqueName, combine };
})(window);
