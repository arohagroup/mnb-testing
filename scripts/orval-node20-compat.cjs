// Process-only compatibility for Orval on Node 20.
if (!Map.groupBy) {
  Map.groupBy = function(items, callback) {
    const result = new Map();
    let index = 0;
    for (const item of items) {
      const key = callback(item,index++);
      if (!result.has(key)) result.set(key,[]);
      result.get(key).push(item);
    }
    return result;
  };
}
