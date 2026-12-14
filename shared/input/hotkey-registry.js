(function (global) {
  'use strict';

  const MOD_ORDER = ['ctrl', 'alt', 'shift'];

  const CODE_TO_KEY = {
    BracketLeft: '[',
    BracketRight: ']',
    Space: 'space',
    Equal: '=',
    Minus: '-',
    Slash: '/'
  };

  const KEY_DISPLAY = {
    ctrl: 'Ctrl',
    alt: 'Alt',
    shift: 'Shift',
    escape: 'Esc',
    enter: 'Enter',
    tab: 'Tab',
    space: 'Space',
    backspace: 'Backspace',
    delete: 'Del',
    arrowup: '↑',
    arrowdown: '↓',
    arrowleft: '←',
    arrowright: '→',
    '=': '=',
    '-': '-',
    '[': '[',
    ']': ']',
    '?': '?'
  };

  function canonicalKeyToken(raw) {
    if (!raw) return '';
    const lower = String(raw).trim().toLowerCase();
    if (lower === 'esc') return 'escape';
    if (lower === 'del') return 'delete';
    if (lower === ' ' || lower === 'spacebar') return 'space';
    if (lower === 'cmd' || lower === 'meta' || lower === 'control') return 'ctrl';
    if (lower === 'option') return 'alt';
    if (lower === '+') return '=';
    if (lower === '_') return '-';
    return lower;
  }

  function normalizeCombo(combo) {
    if (!combo) return '';
    const str = String(combo).trim();
    if (str === '+') return '=';
    const parts = str.split('+').map(p => p.trim()).filter(Boolean);
    const mods = new Set();
    let key = '';
    for (let i = 0; i < parts.length; i++) {
      const tok = canonicalKeyToken(parts[i]);
      if (tok === 'ctrl' || tok === 'alt' || tok === 'shift') mods.add(tok);
      else key = tok;
    }
    if (!key) return '';
    // Character shortcuts like '?' already imply Shift on US layouts; keep canonical '?' without duplicating shift
    if (key === '?' && mods.has('shift') && mods.size === 1) mods.delete('shift');
    const ordered = [];
    for (let i = 0; i < MOD_ORDER.length; i++) {
      if (mods.has(MOD_ORDER[i])) ordered.push(MOD_ORDER[i]);
    }
    ordered.push(key);
    return ordered.join('+');
  }

  function eventToCombo(ev) {
    if (!ev) return '';
    const rawKey = ev.key || '';
    if (rawKey === 'Control' || rawKey === 'Shift' || rawKey === 'Alt' || rawKey === 'Meta') return '';
    const mods = [];
    if (ev.ctrlKey || ev.metaKey) mods.push('ctrl');
    if (ev.altKey) mods.push('alt');

    let key = '';
    if (ev.code === 'Space') {
      key = 'space';
    } else if (ev.code === 'BracketLeft' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      key = '[';
    } else if (ev.code === 'BracketRight' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      key = ']';
    } else if (rawKey === '?' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      key = '?';
    } else if ((ev.ctrlKey || ev.metaKey) && (rawKey === '=' || rawKey === '+')) {
      key = '=';
    } else if ((ev.ctrlKey || ev.metaKey) && (rawKey === '-' || rawKey === '_')) {
      key = '-';
    } else {
      key = canonicalKeyToken(rawKey || CODE_TO_KEY[ev.code] || '');
    }

    if (!key) return '';
    // Include shift except for symbol keys whose shifted character IS the key (e.g. '?', ctrl+='+', ctrl+-'_')
    const skipShift = key === '?' || ((ev.ctrlKey || ev.metaKey) && (key === '=' || key === '-'));
    if (ev.shiftKey && !skipShift) mods.push('shift');

    mods.push(key);
    return mods.join('+');
  }

  function formatCombo(combo) {
    const norm = normalizeCombo(combo);
    if (!norm) return String(combo || '');
    const parts = norm.split('+');
    return parts.map(p => {
      if (KEY_DISPLAY[p]) return KEY_DISPLAY[p];
      if (p.length === 1) return p.toUpperCase();
      return p.charAt(0).toUpperCase() + p.slice(1);
    }).join('+');
  }

  class HotkeyRegistry {
    constructor() {
      this._entries = new Map();       // id -> entry
      this._order = [];                // insertion order of ids
      this._comboMap = new Map();      // normalized combo -> array of command entries
      this._conflicts = [];            // { combo, commandIds }
    }

    register(def) {
      if (!def || !def.id) throw new Error('HotkeyRegistry.register requires an id');
      if (this._entries.has(def.id)) {
        throw new Error(`Duplicate command id registered: ${def.id}`);
      }
      const kind = def.kind || 'command'; // 'command' | 'modifier' | 'widget'
      const rawShortcuts = Array.isArray(def.shortcuts)
        ? def.shortcuts
        : (def.shortcut ? [def.shortcut] : []);
      const shortcuts = kind === 'command'
        ? rawShortcuts.map(normalizeCombo).filter(Boolean)
        : rawShortcuts.slice();

      const entry = {
        id: def.id,
        category: def.category || 'General',
        label: def.label || def.id,
        description: def.description || '',
        kind,
        shortcuts,
        displayShortcuts: def.displayShortcuts
          ? def.displayShortcuts.slice()
          : (kind === 'command' ? shortcuts.map(formatCombo) : rawShortcuts.slice()),
        allowInTextInput: Boolean(def.allowInTextInput),
        preventDefault: def.preventDefault !== false,
        when: typeof def.when === 'function' ? def.when : null,
        run: typeof def.run === 'function' ? def.run : null,
        onKeyUp: typeof def.onKeyUp === 'function' ? def.onKeyUp : null
      };

      this._entries.set(entry.id, entry);
      this._order.push(entry.id);

      if (kind === 'command') {
        for (let i = 0; i < shortcuts.length; i++) {
          const c = shortcuts[i];
          let list = this._comboMap.get(c);
          if (!list) { list = []; this._comboMap.set(c, list); }
          list.push(entry);
        }
        this._recomputeConflicts();
      }
      return entry;
    }

    registerAll(list) {
      for (let i = 0; i < list.length; i++) this.register(list[i]);
      return this;
    }

    _recomputeConflicts() {
      const conflicts = [];
      for (const [combo, list] of this._comboMap.entries()) {
        if (list.length > 1) {
          conflicts.push({ combo, display: formatCombo(combo), commandIds: list.map(e => e.id) });
        }
      }
      this._conflicts = conflicts;
    }

    get(id) {
      return this._entries.get(id) || null;
    }

    getPrimaryShortcut(id) {
      const e = this._entries.get(id);
      return (e && e.displayShortcuts.length > 0) ? e.displayShortcuts[0] : '';
    }

    getConflicts() {
      return this._conflicts.slice();
    }

    listAll() {
      return this._order.map(id => this._entries.get(id));
    }

    listByCategory() {
      const groups = new Map();
      for (let i = 0; i < this._order.length; i++) {
        const e = this._entries.get(this._order[i]);
        if (!groups.has(e.category)) groups.set(e.category, []);
        groups.get(e.category).push(e);
      }
      const out = [];
      for (const [category, items] of groups.entries()) {
        out.push({ category, items });
      }
      return out;
    }

    getCounts() {
      let commands = 0, bindings = 0, modifiers = 0, widgets = 0;
      for (let i = 0; i < this._order.length; i++) {
        const e = this._entries.get(this._order[i]);
        if (e.kind === 'command') { commands++; bindings += e.shortcuts.length; }
        else if (e.kind === 'modifier') modifiers++;
        else if (e.kind === 'widget') widgets++;
      }
      return { commands, bindings, modifiers, widgets, conflicts: this._conflicts.length };
    }

    execute(id, ev) {
      const e = this._entries.get(id);
      if (!e || !e.run) return false;
      if (e.when && !e.when(ev)) return false;
      e.run(ev);
      return true;
    }

    handleKeyDown(ev, opts) {
      const isTextFocused = opts && typeof opts.isTextFocused === 'function' ? opts.isTextFocused : () => false;
      const combo = eventToCombo(ev);
      if (!combo) return false;
      const list = this._comboMap.get(combo);
      if (!list || list.length === 0) return false;
      const textFocused = isTextFocused();
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (textFocused && !entry.allowInTextInput) continue;
        if (entry.when && !entry.when(ev)) continue;
        if (!entry.run) continue;
        if (entry.preventDefault) ev.preventDefault();
        const result = entry.run(ev);
        if (result !== false) return true;
      }
      return false;
    }

    handleKeyUp(ev) {
      const combo = eventToCombo(ev);
      if (!combo) return false;
      const list = this._comboMap.get(combo);
      if (!list || list.length === 0) return false;
      let handled = false;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (entry.onKeyUp) {
          entry.onKeyUp(ev);
          handled = true;
        }
      }
      return handled;
    }

    syncDomBindings(root) {
      const scope = root || document;
      if (!scope || !scope.querySelectorAll) return;
      scope.querySelectorAll('[data-cmd]').forEach(el => {
        const id = el.getAttribute('data-cmd');
        const entry = this._entries.get(id);
        if (!entry) return;
        const primary = entry.displayShortcuts[0] || '';
        const scEl = el.querySelector('.menu-shortcut');
        if (scEl && primary) scEl.textContent = primary;
        const tipBase = el.getAttribute('data-tooltip-base');
        if (tipBase) {
          el.title = primary ? `${tipBase} (${primary})` : tipBase;
        }
      });
    }
  }

  global.PenKernel = global.PenKernel || {};
  global.PenKernel.hotkeys = {
    HotkeyRegistry,
    normalizeCombo,
    eventToCombo,
    formatCombo
  };
})(window);
