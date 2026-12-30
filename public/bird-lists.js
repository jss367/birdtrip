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

  // eBird has dropped hyphens from some names, and other lists never had them.
  function nameKey(name) {
    return name.replaceAll("-", " ");
  }

  function currentNames(key) {
    return Object.hasOwn(root.BirdtripOldNames, key) ? root.BirdtripOldNames[key] : [];
  }

  // Names on the list that eBird has since split into several species. The
  // list can't say which one was seen. Naming any of them settles it.
  function splitNames(list) {
    const names = new Set((list?.species || []).map(nameKey));
    const splits = new Map();
    for (const name of names) {
      const now = currentNames(name);
      // Common and scientific names of one bird lead to the same species.
      if (now.length > 1 && !splits.has(now.join()) && !now.some(item => names.has(nameKey(item.toLowerCase())))) {
        splits.set(now.join(), { name, now });
      }
    }
    return [...splits.values()];
  }

  // Everything to treat as already seen: the list itself, renamed species under
  // their new names, and every species an unsettled old name could mean.
  function seen(list) {
    const names = new Set((list?.species || []).flatMap(name => [name, nameKey(name)]));
    const renamed = [...names].map(currentNames).filter(now => now.length === 1).flat();
    for (const name of [...renamed, ...splitNames(list).flatMap(item => item.now)]) names.add(nameKey(name.toLowerCase()));
    return names;
  }

  root.BirdLists = { read, uniqueName, combine, nameKey, splitNames, seen };
})(window);
