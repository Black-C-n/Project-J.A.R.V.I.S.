/** UTF-8 byte ceiling, not a model-specific tokenizer. Stored originals are untouched. */
export function boundedMemory(data: Record<string, any>, maxBytes = 8192): Record<string, any> {
  let truncated = false;
  function clip(value: any, key = "", depth = 0): any {
    if (typeof value === "string" && (value.includes('[truncated]') || value === '{"omitted":true}')) truncated = true;
    if (depth > 8) { truncated = true; return "[omitted]"; }
    if (typeof value === "string" && value.length > 512) {
      truncated = true;
      return key.endsWith("_json") ? JSON.stringify({ omitted: true, original_bytes: Buffer.byteLength(value) }) : value.slice(0, 480) + "…[truncated]";
    }
    if (Array.isArray(value)) {
      if (value.length > 50) truncated = true;
      return value.slice(0,50).map(v => clip(v,"",depth+1));
    }
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,clip(v,k,depth+1)]));
    return value;
  }
  const result = clip(data);
  result._budget = { truncated, max_bytes:maxBytes, approximate_tokens:0, estimate:"ceil(UTF8 bytes / 3); not model token count" };
  // Recovery identifiers are retained before optional historical records.
  const removalOrder = ["tracks","sessions","decisions","tasks","personality","record","recovery_required"];
  while (Buffer.byteLength(JSON.stringify(result)) > maxBytes - 100) {
    result._budget.truncated = true;
    const key = removalOrder.find(k => Array.isArray(result[k]) ? result[k].length > 0 : result[k] != null);
    if (!key) throw new Error("MEMORY_RESPONSE_BUDGET_EXCEEDED");
    if (Array.isArray(result[key])) result[key].pop(); else result[key] = null;
  }
  if (result.pagination) {
    result.pagination.next_offsets = Object.fromEntries(["tracks","sessions","decisions","tasks","recovery_required"]
      .map(k=>[k,result.pagination.offset + (result[k]?.length ?? 0)]));
    result.pagination.notice = "Use category plus its next_offset; zero returned means reduce string detail or increase budget, not end of archive.";
  }
  // Pagination metadata above is bounded but needs to be included in the final ceiling.
  if (Buffer.byteLength(JSON.stringify(result)) > maxBytes - 100 && result.pagination) delete result.pagination.notice;
  if (Buffer.byteLength(JSON.stringify(result)) > maxBytes - 100) return boundedMemory({ ...result, pagination: undefined },maxBytes);
  result._budget.approximate_tokens = Math.ceil(Buffer.byteLength(JSON.stringify(result))/3);
  return result;
}
