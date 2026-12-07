'use strict';

// Barramento de eventos do Media Core.
// Regra: o produtor publica DEPOIS de persistir. A UI nunca ve um estado que o
// disco ainda nao tem. Falha de assinante nunca derruba a operacao de origem.

const { isPlainObject, safeErrorMessage } = require('./validation.cjs');

const MAX_SUBSCRIBERS = 50;

class MediaEventBus {
  constructor(options = {}) {
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this._subscribers = new Set();
    this._sequence = 0;
  }

  subscribe(handler) {
    if (typeof handler !== 'function') throw new TypeError('Assinante invalido.');
    if (this._subscribers.size >= MAX_SUBSCRIBERS) {
      this.logger('media: limite de assinantes atingido');
      return () => {};
    }
    this._subscribers.add(handler);
    return () => { this._subscribers.delete(handler); };
  }

  publish(event) {
    if (!isPlainObject(event) || typeof event.type !== 'string' || !event.type) return false;
    this._sequence += 1;
    const envelope = Object.freeze({ ...event, sequence: this._sequence, at: new Date().toISOString() });
    for (const handler of [...this._subscribers]) {
      try {
        handler(envelope);
      } catch (error) {
        this.logger('media: assinante falhou em ' + event.type + ': ' + safeErrorMessage(error));
      }
    }
    return true;
  }

  get subscriberCount() {
    return this._subscribers.size;
  }

  get sequence() {
    return this._sequence;
  }
}

module.exports = { MediaEventBus };
