// Process-only compatibility for Orval's Map.groupBy use on Node 20.
// Load with NODE_OPTIONS=--require=<absolute path to this file> for codegen.
if (typeof Map.groupBy !== "function") {
  Map.groupBy = function groupBy(items, keyFor) {
    const groups = new Map();
    let index = 0;
    for (const item of items) {
      const key = keyFor(item, index++);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return groups;
  };
}
