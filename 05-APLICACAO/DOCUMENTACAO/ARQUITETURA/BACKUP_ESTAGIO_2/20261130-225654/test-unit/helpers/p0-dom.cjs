'use strict';

// DOM minimo e determinístico para exercitar o shell P0 em node:vm.
// Nao substitui um navegador: implementa apenas o que p0-shell.js utiliza.

const IDS = [
  'p0Shell', 'p0NewChat', 'p0History', 'p0TopTitle', 'p0StatusDot', 'p0StatusText',
  'p0TargetLabel', 'p0TargetDetail', 'p0ModelChip', 'p0ContextChip', 'p0ToolsChip',
  'p0Version', 'p0Welcome', 'p0Messages', 'p0Scroll', 'p0Input', 'p0Send', 'p0Cancel',
  'p0ModelSelect', 'p0AgentSelect', 'p0EffortSelect', 'p0Typing', 'p0ActivityText',
  'p0ToolList', 'p0Toast', 'p0ApprovalModal', 'p0ApprovalTool', 'p0ApprovalArgs',
  'p0ApprovalAllow', 'p0ApprovalDeny'
];

function matches(node, selector) {
  const text = String(selector || '');
  if (text.startsWith('.')) return node._classes.has(text.slice(1));
  if (text.startsWith('[data-') && text.endsWith(']')) {
    const raw = text.slice(1, -1);
    const eq = raw.indexOf('=');
    const key = (eq < 0 ? raw : raw.slice(0, eq)).replace('data-', '').replace(/-([a-z])/g, (_m, c) => c.toUpperCase());
    if (eq < 0) return Object.hasOwn(node.dataset, key);
    const expected = raw.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    return node.dataset[key] === expected;
  }
  return node.tagName === text.toUpperCase();
}

class NodeStub {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this._classes = new Set();
    this._text = '';
    this._html = '';
    this.listeners = new Map();
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.title = '';
    this.scrollTop = 0;
    this.scrollHeight = 100;
    this.classList = {
      add: (...names) => names.forEach((name) => this._classes.add(name)),
      remove: (...names) => names.forEach((name) => this._classes.delete(name)),
      contains: (name) => this._classes.has(name),
      toggle: (name, force) => {
        const next = force === undefined ? !this._classes.has(name) : Boolean(force);
        if (next) this._classes.add(name);
        else this._classes.delete(name);
        return next;
      }
    };
  }

  get className() { return [...this._classes].join(' '); }
  set className(value) { this._classes = new Set(String(value).split(/\s+/).filter(Boolean)); }

  get textContent() { return this._text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) {
    this._text = String(value);
    this.children.forEach((child) => { child.parentNode = null; });
    this.children = [];
  }

  get innerHTML() { return this._html; }
  set innerHTML(value) {
    this._html = String(value);
    // textContent do navegador reflete o texto do HTML atribuido.
    this._text = this._html.replace(/<[^>]*>/g, '');
    this.children.forEach((child) => { child.parentNode = null; });
    this.children = [];
  }

  appendChild(child) {
    if (!child) return child;
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes) {
    this.children.forEach((child) => { child.parentNode = null; });
    this.children = [];
    nodes.forEach((node) => { if (node) this.appendChild(node); });
  }

  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(callback);
  }

  emit(type, event = {}) {
    const payload = { target: this, preventDefault() {}, ...event };
    (this.listeners.get(type) || []).forEach((callback) => callback(payload));
    return payload;
  }

  focus() {}

  querySelector(selector) {
    for (const child of this.children) {
      if (matches(child, selector)) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  closest(selector) {
    let node = this;
    while (node) {
      if (matches(node, selector)) return node;
      node = node.parentNode;
    }
    return null;
  }
}

function createDom() {
  const elements = new Map(IDS.map((id) => [id, new NodeStub(id === 'p0Input' ? 'textarea' : 'div')]));
  const body = new NodeStub('body');
  const documentListeners = new Map();
  const document = {
    body,
    readyState: 'complete',
    getElementById: (id) => elements.get(id) || null,
    createElement: (tag) => new NodeStub(tag),
    addEventListener: (type, callback) => {
      if (!documentListeners.has(type)) documentListeners.set(type, []);
      documentListeners.get(type).push(callback);
    },
    emit: (type, event = {}) => {
      (documentListeners.get(type) || []).forEach((callback) => callback({ target: body, preventDefault() {}, ...event }));
    }
  };
  return { document, body, el: (id) => elements.get(id) };
}

module.exports = { createDom, NodeStub, IDS };
