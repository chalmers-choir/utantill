import type { Plan } from "@utantill/core/changeset";

type Mark = { text: string; changed: boolean };

// Mark the tokens outside the longest common run on each side.
export function compare(before: string[], after: string[]) {
  const n = before.length,
    m = after.length;
  const table = Array.from({ length: n + 1 }, () => Array.from({ length: m + 1 }, () => 0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      table[i][j] = before[i] === after[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const left: Mark[] = [],
    right: Mark[] = [];
  let i = 0,
    j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) {
      left.push({ text: before[i++], changed: false });
      right.push({ text: after[j++], changed: false });
    } else if (j < m && (i >= n || table[i][j + 1] >= table[i + 1][j])) right.push({ text: after[j++], changed: true });
    else left.push({ text: before[i++], changed: true });
  }
  return { left, right };
}

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const where = (d: Plan["diff"][number]) =>
  `Bar ${d.bar}` + (d.bar !== String(d.m + 1) && !d.bar.startsWith("#") ? ` (#${d.m + 1})` : "");
// Pair the before and after lines of a diff by their kind ("notes", "words v2", "form").
function pairs(d: Plan["diff"][number]) {
  const split = (line: string) => {
    const kind = d.voice === "form" ? "form" : (/^(notes|words v\d)/.exec(line)?.[1] ?? line);
    return [kind, line.slice(d.voice === "form" ? 0 : kind.length).trim()] as const;
  };
  const before = new Map(d.before.map(split)),
    after = new Map(d.after.map(split));
  return [...new Set([...before.keys(), ...after.keys()])].map((kind) => ({
    kind,
    before: (before.get(kind) ?? "").split(/\s+/).filter(Boolean),
    after: (after.get(kind) ?? "").split(/\s+/).filter(Boolean),
  }));
}

export function planText(plan: Plan) {
  const out = [`Plan for “${plan.title}” (${plan.song}) at revision ${plan.revision}, from ${plan.source}`, ""];
  plan.changes.forEach((c, i) => out.push(`${i + 1}. ${c.target}`, `   ${c.why}`));
  out.push("");
  for (const d of plan.diff) {
    out.push(`~ ${d.voice} · ${where(d)}`);
    for (const p of pairs(d)) {
      const before = p.before.join(" "),
        after = p.after.join(" ");
      if (before === after) continue;
      out.push(`    - ${p.kind.padEnd(8)}  ${before}`, `    + ${p.kind.padEnd(8)}  ${after}`);
    }
  }
  const bars = new Set(plan.diff.map((d) => d.bar)).size;
  out.push("", `${plan.diff.length} line(s) changed in ${bars} bar(s).`);
  return out.join("\n");
}

function row(label: string, marks: Mark[], tone: "old" | "new") {
  const cells = marks.map((m) => `<span class="${m.changed ? tone : ""}">${escape(m.text)}</span>`).join(" ");
  return `<tr><th>${label}</th><td>${cells || '<span class="none">—</span>'}</td></tr>`;
}

export function planHtml(plan: Plan) {
  const editor = new URL("/library/" + encodeURIComponent(plan.song), plan.source).href;
  const changes = plan.changes
    .map((c) => `<li><strong>${escape(c.target)}</strong><p>${escape(c.why)}</p></li>`)
    .join("");
  const bars = plan.diff
    .map((d) => {
      const rows = pairs(d).map((p) => ({ kind: p.kind, ...compare(p.before, p.after) }));
      return `<section><h3>${escape(where(d))} <small>${escape(d.voice)}</small></h3><table>
        ${rows.map((r, i) => row(i ? "" : "Before", r.left, "old")).join("")}
        ${rows.map((r, i) => row(i ? "" : "After", r.right, "new")).join("")}
      </table></section>`;
    })
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Plan · ${escape(plan.title)}</title>
<style>
  :root { color-scheme: light dark; --ink: #1d1b18; --muted: #6d665c; --line: #e4ddd2; --paper: #fbf8f3; --old: #b3261e; --old-bg: #fbe3e0; --new: #1d6b3a; --new-bg: #dcf1e2; }
  @media (prefers-color-scheme: dark) { :root { --ink: #ece6dc; --muted: #a89f92; --line: #3a352f; --paper: #1b1916; --old: #ffb4ab; --old-bg: #5c1d18; --new: #a6e3b8; --new-bg: #173d24; } }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.5 ui-sans-serif, system-ui, sans-serif; }
  main { max-width: 960px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  h2 { font-size: 15px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 32px 0 12px; }
  h3 { font-size: 15px; margin: 0 0 8px; }
  h3 small { color: var(--muted); font-weight: 500; margin-left: 6px; }
  .meta { color: var(--muted); margin: 0; }
  ol { padding-left: 20px; } li p { margin: 2px 0 10px; color: var(--muted); }
  section { border-top: 1px solid var(--line); padding: 14px 0; }
  table { border-collapse: collapse; width: 100%; }
  th { width: 64px; text-align: left; font-weight: 500; color: var(--muted); vertical-align: top; padding: 2px 8px 2px 0; }
  td { font: 14px/1.7 ui-monospace, SFMono-Regular, Menlo, monospace; padding: 2px 0; }
  tr:nth-child(2) td, tr:nth-child(4) td { padding-bottom: 8px; }
  .old { color: var(--old); background: var(--old-bg); text-decoration: line-through; border-radius: 3px; padding: 0 2px; }
  .new { color: var(--new); background: var(--new-bg); border-radius: 3px; padding: 0 2px; }
  .none { color: var(--muted); }
  .steps { background: var(--line); border-radius: 8px; padding: 12px 16px; }
  a { color: inherit; }
</style>
</head>
<body><main>
  <h1>${escape(plan.title)}</h1>
  <p class="meta">${plan.diff.length} changed line(s) · based on revision ${plan.revision} · ${escape(plan.source)} · ${escape(plan.createdAt)}</p>
  <h2>Apply</h2>
  <p class="steps">Open <a href="${escape(editor)}">the song in the editor</a>, choose <strong>Open plan</strong> and select the plan JSON file. Check the score, play it, then choose <strong>Save changes</strong>.</p>
  <h2>Changes</h2>
  <ol>${changes}</ol>
  <h2>Bars</h2>
  ${bars || "<p>No bar changes. The score already matches this changeset.</p>"}
</main></body>
</html>
`;
}
