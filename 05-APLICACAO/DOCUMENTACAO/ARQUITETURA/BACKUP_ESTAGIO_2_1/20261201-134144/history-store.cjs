'use strict';

class HistoryStore {
  constructor(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        typeof options.file !== 'string' || !options.file.trim() ||
        typeof options.loadJson !== 'function' || typeof options.saveJson !== 'function') {
      throw new Error('Historico de conversas invalido.');
    }
    this.file = options.file;
    this.loadJson = options.loadJson;
    this.saveJson = options.saveJson;
  }

  load() {
    const history = this.loadJson(this.file, []);
    return Array.isArray(history) ? history : [];
  }

  save(history) {
    if (!Array.isArray(history) || history.length > 100) throw new Error('Formato de histórico inválido.');
    const serialized = JSON.stringify(history);
    if (Buffer.byteLength(serialized, 'utf8') > 2 * 1024 * 1024) {
      throw new Error('O histórico excede o limite permitido.');
    }
    // A shell mantém as conversas mais recentes no início do array.
    const limited = history.slice(0, 100);
    for (const chat of limited) {
      if (!chat || typeof chat !== 'object' || Array.isArray(chat) ||
          typeof chat.id !== 'string' || !Array.isArray(chat.messages)) {
        throw new Error('Formato de histórico inválido.');
      }
    }
    this.saveJson(this.file, limited);
    return true;
  }
}

module.exports = { HistoryStore };
