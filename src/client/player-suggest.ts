import { esc, isComposing } from "./ui";

export type SuggestField = HTMLInputElement | HTMLTextAreaElement;

export interface SuggestHost {
  match(el: EventTarget | null): el is SuggestField;
  key(el: SuggestField): string;
  candidates(el: SuggestField, query: string): string[];
}

export interface SuggestSnap {
  key: string;
  open: boolean;
  typed: boolean;
  active: string | null;
}

export interface Suggest {
  close(): void;
  refresh(): void;
  hold(): SuggestSnap | null;
  restore(snap: SuggestSnap | null): void;
}

export const SUGGEST_ID = "psug";

export const comboAttrs = `role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${SUGGEST_ID}" autocomplete="off"`;

export function attachSuggest(root: HTMLElement, host: SuggestHost): Suggest {
  const list = document.createElement("ul");
  list.id = SUGGEST_ID;
  list.className = "psug";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "登録した選手");
  list.hidden = true;
  document.body.append(list);

  let field: SuggestField | null = null;
  let items: string[] = [];
  let active = -1;
  let open = false;
  let typed = false;
  let pressing = false;
  let picking = false;
  let holding = false;

  const hide = (): void => {
    list.hidden = true;
    list.replaceChildren();
    items = [];
    active = -1;
    if (field) {
      field.setAttribute("aria-expanded", "false");
      field.removeAttribute("aria-activedescendant");
    }
  };

  const close = (): void => {
    hide();
    field = null;
    open = false;
    typed = false;
  };

  const place = (): void => {
    if (!field || list.hidden) return;
    if (!field.isConnected) {
      close();
      return;
    }
    const r = field.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const width = Math.min(Math.max(r.width, 200), vw - 16);
    const left = Math.min(Math.max(8, r.left), vw - 8 - width);
    const vv = window.visualViewport;
    const bottom = vv ? vv.offsetTop + vv.height : innerHeight;
    list.style.width = `${width}px`;
    list.style.left = `${left + scrollX}px`;
    list.style.top = `${r.bottom + scrollY + 4}px`;
    list.style.maxHeight = `${Math.max(132, Math.min(264, bottom - r.bottom - 12))}px`;
  };

  const setActive = (i: number): void => {
    active = i;
    [...list.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === i)));
    if (!field) return;
    if (i >= 0) {
      field.setAttribute("aria-activedescendant", `${SUGGEST_ID}-${i}`);
      list.children[i]?.scrollIntoView({ block: "nearest" });
    } else {
      field.removeAttribute("aria-activedescendant");
    }
  };

  const show = (keep: string | null = null): void => {
    if (!field) return;
    open = true;
    items = host.candidates(field, typed ? field.value : "");
    if (!items.length) {
      hide();
      return;
    }
    list.innerHTML = items.map((n, i) => `<li id="${SUGGEST_ID}-${i}" role="option" aria-selected="false">${esc(n)}</li>`).join("");
    list.hidden = false;
    field.setAttribute("aria-expanded", "true");
    place();
    setActive(keep === null ? -1 : items.indexOf(keep));
  };

  const pick = (name: string): void => {
    const el = field;
    if (!el) return;
    picking = true;
    el.value = name;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    picking = false;
    hide();
    open = false;
    typed = false;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    try {
      el.setSelectionRange(el.value.length, el.value.length);
    } catch {}
  };

  root.addEventListener("focusin", (e) => {
    if (!host.match(e.target)) return;
    if (field !== e.target) {
      hide();
      field = e.target;
      open = !holding;
      typed = false;
    }
    if (open && !holding) show();
  });

  root.addEventListener("focusout", (e) => {
    if (e.target !== field || pressing) return;
    if (!document.hasFocus()) {
      hide();
      return;
    }
    close();
  });

  root.addEventListener("click", (e) => {
    if (e.target !== field || open) return;
    show();
  });

  root.addEventListener("input", (e) => {
    if (picking || !host.match(e.target)) return;
    if (field !== e.target) {
      hide();
      field = e.target;
    }
    typed = true;
    if (!holding) show();
  });

  root.addEventListener(
    "keydown",
    (e) => {
      if (!field || e.target !== field) return;
      if (e.isComposing || e.keyCode === 229 || isComposing()) return;
      const shown = !list.hidden && items.length > 0;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!shown) show();
        if (!items.length) return;
        e.preventDefault();
        const n = items.length;
        setActive(e.key === "ArrowDown" ? (active + 1) % n : active <= 0 ? n - 1 : active - 1);
        return;
      }
      if (e.key === "Enter" && shown && active >= 0) {
        e.preventDefault();
        e.stopPropagation();
        pick(items[active]!);
        return;
      }
      if (e.key === "Escape" && shown) {
        e.preventDefault();
        e.stopPropagation();
        hide();
        open = false;
      }
    },
    true,
  );

  const release = (): void => {
    if (!pressing) return;
    setTimeout(() => {
      pressing = false;
      if (field && document.activeElement !== field) close();
    }, 400);
  };
  list.addEventListener("pointerdown", (e) => {
    pressing = true;
    e.preventDefault();
  });
  list.addEventListener("mousedown", (e) => e.preventDefault());
  document.addEventListener("pointerup", release, true);
  document.addEventListener("pointercancel", release, true);
  list.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[role="option"]');
    if (!li) return;
    const i = [...list.children].indexOf(li);
    if (i >= 0 && items[i] !== undefined) pick(items[i]);
  });

  document.addEventListener("scroll", place, { capture: true, passive: true });
  addEventListener("resize", place);
  window.visualViewport?.addEventListener("resize", place);

  return {
    close,
    refresh() {
      if (!open || !field || document.activeElement !== field) return;
      show(items[active] ?? null);
    },
    hold() {
      holding = true;
      return field ? { key: host.key(field), open, typed, active: items[active] ?? null } : null;
    },
    restore(snap) {
      holding = false;
      const a = document.activeElement;
      if (!snap || !host.match(a) || host.key(a) !== snap.key) {
        close();
        return;
      }
      hide();
      field = a;
      open = snap.open;
      typed = snap.typed;
      if (open) show(snap.active);
    },
  };
}
