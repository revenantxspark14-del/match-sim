import { h } from "./dom.js";
import { parseImport, applyImport } from "./quickimport.js";

const LABEL = { valid: "Valid", invalid: "Invalid", duplicate: "Duplicate", done: "Already completed", mismatch: "Opponent mismatch" };

/** onConfirm(newTournament) must save it and return true, or return false and leave things as they were. */
export function openQuickImport(t, me, onConfirm) {
  const overwrite = new Set();
  const sum = h("p", { class: "hint", "aria-live": "polite" }), out = h("div", { class: "qi-list" }), err = h("p", { class: "err" });
  const ta = h("textarea", { rows: 7, "aria-label": "Results to import", placeholder: "1 Arsenal FC 3-0\n2 Everton 4-0\n3 Liverpool 5-1", spellcheck: "false",
    oninput: () => { overwrite.clear(); out.replaceChildren(); err.textContent = ""; summary(); } });
  const ok = h("button", { type: "button", class: "primary", disabled: true, onclick: () => {
    try {
      const res = applyImport(t, me, ta.value, overwrite);
      if (!onConfirm(res.t)) { err.textContent = "Could not save on this device (storage may be full). Nothing was changed."; return; }
      done(res);
    } catch (e) { err.textContent = "Import failed, nothing was changed. " + e.message; }
  } }, "Confirm import");
  const dlg = h("dialog", { class: "qi", onclose: () => dlg.remove() });
  const close = label => h("button", { type: "button", onclick: () => dlg.close() }, label);

  function summary() {
    const rows = parseImport(t, me, ta.value), n = s => rows.filter(r => r.status === s).length;
    sum.textContent = `Lines: ${rows.length}. Valid: ${n("valid")}. Invalid: ${n("invalid")}. Duplicates: ${n("duplicate")}. Already completed: ${n("done")}. Opponent mismatches: ${n("mismatch")}.`;
    ok.disabled = true;
    return rows;
  }
  function preview() {
    const rows = summary();
    const refresh = () => (ok.disabled = !rows.some(r => r.status === "valid" || (r.canOverwrite && overwrite.has(r.gp))));
    out.replaceChildren(...rows.map(r => h("div", { class: "qi-row " + r.status },
      h("strong", null, r.gp ? `${r.gp}. ${r.opp} ${r.score}` : r.line), h("span", null, LABEL[r.status]),
      r.note ? h("small", null, r.note) : null,
      r.canOverwrite ? h("label", { class: "check" }, h("input", { type: "checkbox", checked: overwrite.has(r.gp),
        onchange: e => { overwrite[e.target.checked ? "add" : "delete"](r.gp); refresh(); } }), "Overwrite") : null)));
    refresh();
  }
  function done(res) {
    const r = res.record;
    dlg.replaceChildren(h("h2", null, "Import completed"),
      ...[`Results imported: ${res.imported}`, `Invalid entries skipped: ${res.invalid}`, `Duplicate entries skipped: ${res.duplicates}`,
        `Existing results overwritten: ${res.overwritten}`, `Completed matches left as they were: ${res.skippedDone}`, `Remaining scheduled fixtures: ${res.remaining}`,
        `Your record: P${r.p} W${r.w} D${r.d} L${r.l}, goals ${r.gf}-${r.ga} (${r.gf - r.ga}), win ${r.p ? Math.round(100 * r.w / r.p) : 0}%, clean sheets ${r.cs}`,
        res.level ? "A knockout tie is level. Add extra time or penalties on its card." : ""].filter(Boolean).map(x => h("p", null, x)),
      close("Done"));
  }
  dlg.append(h("h2", null, "Quick Import Results"),
    h("p", { class: "hint" }, `One match per line: number, opponent, ${t.roster[me].name}'s goals, opponent's goals. The number is the GP in your fixtures.`),
    ta, sum, h("div", { class: "row" }, h("button", { type: "button", onclick: preview }, "Parse results")), out, err,
    h("div", { class: "row" }, ok, close("Cancel")));
  document.body.append(dlg);
  dlg.showModal();
}
