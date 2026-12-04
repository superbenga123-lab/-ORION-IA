'use strict';

class FilesystemTreeView {
  constructor({ api, tree, status, selectedPath, entries, refreshButton, moreButton, privacyNote }) {
    Object.assign(this, { api, tree, status, selectedPath, entries, refreshButton, moreButton, privacyNote });
    this.nodes = new Map();
    this.elements = new Map();
    this.selected = '';
    this.focused = '';
    this.active = false;
    this.initializing = null;
    this.refreshing = false;
    this.timer = null;
    this.tree.addEventListener('keydown', event => this.onKeyDown(event));
    this.refreshButton.addEventListener('click', () => this.refresh(true));
    this.moreButton.addEventListener('click', () => {
      const node = this.nodes.get(this.selected);
      if (node) this.load(node, { more: true });
    });
  }

  async open() {
    this.active = true;
    if (!this.nodes.size) await this.initialize();
    if (!this.active || this.timer) return;
    this.timer = setInterval(() => {
      if (this.active && document.visibilityState !== 'hidden') this.refresh(false);
    }, 5000);
  }

  close() {
    this.active = false;
    clearInterval(this.timer);
    this.timer = null;
  }

  async initialize() {
    if (this.initializing) return this.initializing;
    this.initializing = (async () => {
      this.status.textContent = 'Consultando a raiz autorizada…';
      try {
        const result = await this.api.getFilesystemRoot();
        if (!result.ok) { this.status.textContent = result.error.message; return; }
        const root = this.makeNode(result.root, null);
        this.nodes.set('', root);
        this.selected = '';
        this.focused = '';
        this.status.textContent = 'Raiz autorizada pronta. Expanda a pasta para ver os módulos.';
        this.render();
      } catch {
        this.status.textContent = 'Não foi possível consultar a árvore local. Tente atualizar.';
      }
    })();
    try { await this.initializing; }
    finally { this.initializing = null; }
  }

  makeNode(entry, parent) {
    return { ...entry, parent, expanded: false, loaded: false, loading: false, children: [], entries: [], cursor: null, pages: 0, hiddenCount: 0, error: null, errorCode: null, request: 0 };
  }

  removeNode(key) {
    const node = this.nodes.get(key);
    if (!node) return;
    node.request += 1;
    node.children.forEach(child => this.removeNode(child));
    this.nodes.delete(key);
  }

  recoverSelection() {
    while (!this.nodes.has(this.selected) && this.selected) {
      this.selected = this.selected.includes('/') ? this.selected.slice(0, this.selected.lastIndexOf('/')) : '';
    }
    if (!this.nodes.has(this.focused)) this.focused = this.selected;
  }

  async load(node, { more = false, refresh = false } = {}) {
    if (node.loading || node.blocked || !this.nodes.has(node.relativePath)) return;
    if (more && !node.cursor) return;
    const request = ++node.request;
    const pageCount = refresh ? Math.max(1, node.pages) : 1;
    node.loading = true;
    node.error = null;
    node.errorCode = null;
    this.render();
    try {
      let cursor = more ? node.cursor : null;
      let collected = more ? [...node.entries] : [];
      let hiddenCount = more ? node.hiddenCount : 0;
      let pages = more ? node.pages : 0;
      for (let page = 0; page < pageCount; page += 1) {
        const result = await this.api.listFilesystemDirectory(node.relativePath, cursor);
        if (request !== node.request || !this.nodes.has(node.relativePath)) return;
        if (!result.ok) {
          node.error = result.error.message;
          node.errorCode = result.error.code;
          if (!more || result.error.code !== 'CURSOR_IN_USE') node.cursor = null;
          node.loaded = true;
          return;
        }
        collected.push(...result.entries);
        hiddenCount += result.hiddenCount;
        pages += 1;
        cursor = result.cursor;
        if (!cursor) break;
      }
      const unique = new Map(collected.map(entry => [entry.relativePath, entry]));
      node.entries = [...unique.values()].sort((a, b) => {
        const directoryDifference = Number(b.kind === 'directory') - Number(a.kind === 'directory');
        return directoryDifference || a.name.localeCompare(b.name, 'pt-BR', { numeric: true });
      });
      const children = [];
      for (const entry of node.entries.filter(item => item.kind === 'directory' || item.kind === 'link')) {
        let child = this.nodes.get(entry.relativePath);
        if (child && (child.kind !== entry.kind || child.blocked !== entry.blocked)) {
          this.removeNode(entry.relativePath);
          child = null;
        }
        if (!child) {
          child = this.makeNode(entry, node.relativePath);
          this.nodes.set(entry.relativePath, child);
        }
        children.push(entry.relativePath);
      }
      for (const old of node.children) if (!children.includes(old)) this.removeNode(old);
      node.children = children;
      node.cursor = cursor;
      node.hiddenCount = hiddenCount;
      node.pages = pages;
      node.loaded = true;
    } catch {
      if (request === node.request) node.error = 'Falha na consulta local. Use Atualizar para tentar novamente.';
    } finally {
      if (request === node.request) {
        node.loading = false;
        this.recoverSelection();
        this.render();
      }
    }
  }

  async refresh(all) {
    if (this.refreshing) return;
    if (!this.nodes.size) { await this.initialize(); return; }
    this.refreshing = true;
    this.refreshButton.disabled = true;
    try {
      const keys = all
        ? [...this.nodes.values()].filter(node => node.expanded || node.relativePath === this.selected).map(node => node.relativePath)
        : [this.selected];
      for (const key of keys) {
        const node = this.nodes.get(key);
        if (node && !node.loading) await this.load(node, { refresh: true });
      }
    } finally {
      this.refreshing = false;
      this.refreshButton.disabled = false;
    }
  }

  async select(node, focus = true) {
    this.selected = node.relativePath;
    this.focused = node.relativePath;
    this.render();
    if (focus) this.elements.get(node.relativePath)?.focus({ preventScroll: true });
    if (!node.loaded && !node.loading && !node.blocked) await this.load(node);
  }

  async toggle(node) {
    if (node.blocked) return;
    node.expanded = !node.expanded;
    if (!node.expanded && (node.relativePath === '' || this.focused.startsWith(node.relativePath + '/'))) this.focused = node.relativePath;
    this.render();
    if (node.expanded && !node.loaded) await this.load(node);
  }

  renderNode(node, level, last) {
    const item = document.createElement('li');
    item.className = 'filesystem-node' + (last ? ' is-last' : '');
    item.dataset.path = node.relativePath;
    item.setAttribute('role', 'treeitem');
    item.setAttribute('aria-level', String(level));
    item.setAttribute('aria-selected', String(this.selected === node.relativePath));
    item.setAttribute('aria-label', node.name + (node.blocked ? ', link bloqueado' : ''));
    item.tabIndex = this.focused === node.relativePath ? 0 : -1;
    if (node.blocked) item.setAttribute('aria-disabled', 'true');
    else item.setAttribute('aria-expanded', String(node.expanded));
    if (node.loading) item.setAttribute('aria-busy', 'true');
    this.elements.set(node.relativePath, item);
    const row = document.createElement('div');
    row.className = 'filesystem-tree-row';
    const arrow = document.createElement('span');
    arrow.className = 'filesystem-expander';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = node.blocked ? '·' : node.expanded ? '▾' : '▸';
    arrow.addEventListener('click', event => {
      event.stopPropagation();
      this.focused = node.relativePath;
      this.elements.get(node.relativePath)?.focus({ preventScroll: true });
      this.toggle(node);
    });
    const icon = document.createElement('span');
    icon.className = 'filesystem-folder-icon' + (node.blocked ? ' blocked' : '');
    icon.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'filesystem-node-name';
    name.textContent = node.name + (node.blocked ? ' (link bloqueado)' : '');
    row.append(arrow, icon, name);
    row.addEventListener('click', () => this.select(node));
    item.addEventListener('focus', event => {
      if (event.target === item) this.focused = node.relativePath;
    });
    item.appendChild(row);
    if (node.expanded && !node.blocked) {
      const group = document.createElement('ul');
      group.className = 'filesystem-tree-children';
      group.setAttribute('role', 'group');
      const unavailable = ['ACCESS_BLOCKED', 'EACCES', 'ENOENT', 'ENOTDIR'].includes(node.errorCode);
      const children = unavailable ? [] : node.children.map(key => this.nodes.get(key)).filter(Boolean);
      children.forEach((child, index) => group.appendChild(this.renderNode(child, level + 1, index === children.length - 1)));
      if (node.loading || node.error || (node.loaded && !children.length)) {
        const state = document.createElement('li');
        state.className = 'filesystem-node-state';
        state.setAttribute('role', 'none');
        state.textContent = node.loading ? 'Carregando…' : node.error || (node.cursor ? 'Há mais itens a consultar.' : node.entries.length ? 'Sem subpastas.' : node.hiddenCount ? 'Somente itens protegidos.' : 'Diretório vazio.');
        group.appendChild(state);
      }
      if (node.cursor && !node.loading) {
        const pagination = document.createElement('li');
        pagination.setAttribute('role', 'none');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'filesystem-load-more';
        button.textContent = 'Carregar mais itens';
        button.addEventListener('click', () => this.load(node, { more: true }));
        pagination.appendChild(button);
        group.appendChild(pagination);
      }
      item.appendChild(group);
    }
    return item;
  }

  render() {
    const focusedItem = document.activeElement?.closest('.filesystem-node');
    const restoreFocus = focusedItem && this.tree.contains(focusedItem);
    const scrollTop = this.tree.scrollTop;
    const scrollLeft = this.tree.scrollLeft;
    this.elements.clear();
    const list = document.createElement('ul');
    list.className = 'filesystem-tree-root';
    list.setAttribute('role', 'group');
    const root = this.nodes.get('');
    if (root) list.appendChild(this.renderNode(root, 1, true));
    this.tree.replaceChildren(list);
    if (!this.elements.has(this.focused)) {
      let visibleFocus = this.focused;
      while (visibleFocus && !this.elements.has(visibleFocus)) visibleFocus = this.nodes.get(visibleFocus)?.parent ?? '';
      this.focused = visibleFocus;
      this.elements.get(visibleFocus)?.setAttribute('tabindex', '0');
    }
    this.tree.scrollTop = scrollTop;
    this.tree.scrollLeft = scrollLeft;
    if (restoreFocus) this.elements.get(this.focused)?.focus({ preventScroll: true });
    this.renderEntries();
  }

  renderEntries() {
    const node = this.nodes.get(this.selected);
    if (!node) return;
    this.selectedPath.textContent = node.path;
    const focusedEntry = document.activeElement?.closest('.filesystem-entry-button');
    const focusPath = focusedEntry && this.entries.contains(focusedEntry) ? focusedEntry.dataset.path : null;
    const tableScroll = this.entries.closest('.filesystem-table-scroll');
    const scrollTop = tableScroll.scrollTop;
    const scrollLeft = tableScroll.scrollLeft;
    this.entries.replaceChildren();
    let unavailable = node;
    while (unavailable && !['ACCESS_BLOCKED', 'EACCES', 'ENOENT', 'ENOTDIR'].includes(unavailable.errorCode)) unavailable = this.nodes.get(unavailable.parent);
    const message = node.blocked ? 'Links e junctions não são percorridos.' : unavailable?.error || node.error || (node.loading ? 'Carregando diretório…' : !node.loaded ? 'Diretório ainda não consultado. Expanda a pasta para listar os itens.' : node.entries.length ? node.entries.length + ' itens consultados.' + (node.cursor ? ' Há mais itens.' : '') : node.hiddenCount ? 'Itens sensíveis omitidos.' : 'Diretório vazio.');
    this.status.textContent = message;
    this.privacyNote.textContent = 'Somente nomes e tipos; nenhum conteúdo de arquivo é lido.' + (node.hiddenCount ? ' ' + node.hiddenCount + ' itens sensíveis omitidos nesta consulta.' : ' Itens sensíveis são omitidos.');
    this.moreButton.hidden = !node.cursor || node.blocked;
    this.moreButton.disabled = node.loading;
    if (node.blocked || unavailable) {
      if (focusPath !== null) this.elements.get(this.focused)?.focus({ preventScroll: true });
      return;
    }
    if (node.error && node.entries.length) this.status.textContent = 'Última listagem válida. ' + node.error;
    for (const entry of node.entries) {
      const row = document.createElement('tr');
      const name = document.createElement('td');
      const type = document.createElement('td');
      if (entry.kind === 'directory') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'filesystem-entry-button';
        button.dataset.path = entry.relativePath;
        button.textContent = entry.name;
        button.addEventListener('click', () => {
          node.expanded = true;
          const child = this.nodes.get(entry.relativePath);
          if (child) this.select(child);
        });
        name.appendChild(button);
      } else name.textContent = entry.name;
      type.textContent = { directory: 'Pasta', file: 'Arquivo', link: 'Link bloqueado', other: 'Item especial' }[entry.kind];
      row.append(name, type);
      this.entries.appendChild(row);
    }
    tableScroll.scrollTop = scrollTop;
    tableScroll.scrollLeft = scrollLeft;
    if (focusPath !== null) {
      const target = [...this.entries.querySelectorAll('.filesystem-entry-button')].find(button => button.dataset.path === focusPath);
      (target || this.elements.get(this.focused))?.focus({ preventScroll: true });
    }
  }

  onKeyDown(event) {
    const item = event.target.closest('.filesystem-node');
    if (!item || event.target.closest('button')) return;
    const node = this.nodes.get(item.dataset.path);
    if (!node) return;
    const visible = [...this.elements.keys()];
    const index = visible.indexOf(node.relativePath);
    let target = null;
    if (event.key === 'ArrowDown') target = visible[Math.min(index + 1, visible.length - 1)];
    else if (event.key === 'ArrowUp') target = visible[Math.max(0, index - 1)];
    else if (event.key === 'Home') target = visible[0];
    else if (event.key === 'End') target = visible.at(-1);
    else if (event.key === 'ArrowRight') {
      if (!node.blocked && !node.expanded) this.toggle(node);
      else target = node.children[0];
    } else if (event.key === 'ArrowLeft') {
      if (node.expanded && !node.blocked) this.toggle(node);
      else target = node.parent;
    } else if (event.key === 'Enter' || event.key === ' ') this.select(node);
    else return;
    event.preventDefault();
    if (target !== null && target !== undefined) {
      this.focused = target;
      this.render();
      const element = this.elements.get(target);
      element?.focus({ preventScroll: true });
      element?.querySelector('.filesystem-tree-row')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
}
