type Control = HTMLInputElement | HTMLSelectElement;
const sync = new WeakMap<Control, () => void>();

export function refreshReset(control: Control) {
  sync.get(control)?.();
}

// Keep the button outside labels so a reset never toggles a checkbox.
export function resetFor(
  control: Control,
  initial: number | string | boolean,
  name: string,
  restore?: () => void,
  changed?: () => boolean,
) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "resetValue";
  button.title = "Reset " + name + " to " + initial;
  button.setAttribute("aria-label", button.title);
  button.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M3 4v6h6M3 10a9 9 0 1 1 1 7"/></svg>';
  const update = () => {
    button.disabled = changed
      ? !changed()
      : typeof initial === "boolean"
        ? (control as HTMLInputElement).checked === initial
        : typeof initial === "number"
          ? Number(control.value) === initial
          : control.value === initial;
  };
  const reset = () => {
    if (restore) restore();
    else {
      if (typeof initial === "boolean")
        (control as HTMLInputElement).checked = initial;
      else control.value = String(initial);
      control.dispatchEvent(
        new Event(control.type === "range" ? "input" : "change", {
          bubbles: true,
        }),
      );
    }
    update();
  };
  button.onclick = reset;
  if (control.type === "range") control.ondblclick = reset;
  const field = control.closest(".slider")?.querySelector(".field");
  if (field) field.append(button);
  else if (control.parentElement?.matches("label")) {
    const label = control.parentElement;
    const wrap = document.createElement("div");
    wrap.className = "resetRow";
    label.replaceWith(wrap);
    wrap.append(label, button);
  } else control.after(button);
  sync.set(control, update);
  control.addEventListener("input", update);
  control.addEventListener("change", update);
  update();
}
