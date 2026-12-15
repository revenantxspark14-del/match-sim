/** Tiny element builder used by every screen. h("button", { class: "primary", onclick }, "Text"). */
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v === false || v == null) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else if (k === "checked") e.checked = !!v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
export const isInt = s => /^\d+$/.test(String(s).trim());
export const confirm2 = msg => window.confirm(msg) !== false;

/** Number box that keeps a value inside min..max and calls onSet with it. */
export function numBox(value, min, max, onSet, cls = "sc") {
  return h("input", { type: "text", class: cls, inputmode: "numeric", value, onchange: e => {
    const v = e.target.value.trim();
    const n = isInt(v) ? Math.min(max, Math.max(min, +v)) : value;
    e.target.value = n;
    value = n;
    onSet(n);
  } });
}
export function selectBox(options, value, onSet, label) {
  return h("select", { "aria-label": label || null, onchange: e => onSet(e.target.value) },
    options.map(([v, l]) => h("option", { value: v, selected: String(value) === String(v) }, l)));
}
export function checkBox(label, checked, onSet) {
  return h("label", { class: "check" }, h("input", { type: "checkbox", checked, onchange: e => onSet(e.target.checked) }), label);
}
export function field(label, control, hint) {
  return h("div", { class: "field" }, h("label", null, label), control, hint ? h("p", { class: "hint" }, hint) : null);
}
