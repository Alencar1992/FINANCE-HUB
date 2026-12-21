export function csvText(value) {
  const text = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
  const safe = typeof value !== "number" && /^[\s\u200B\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function exportCsv(rows) {
  const headers = [...new Set(rows.flatMap(row => Object.keys(row)))];
  return [headers.map(csvText).join(";"), ...rows.map(row => headers.map(key => csvText(row[key])).join(";"))].join("\n");
}
