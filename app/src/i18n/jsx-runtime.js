// v1.1 — Runtime de JSX propio (babel.config.js → jsxImportSource: 'ks-i18n'): igual al de React, pero en inglés
// traduce los textos fijos al dibujarlos: hijos de tipo texto y props de texto (title, label, placeholder…).
// Con la app en español no hace nada.
import * as R from 'react/jsx-runtime';
import { getLang, tr } from './core';

const TEXT_PROPS = ['title', 'subtitle', 'label', 'placeholder', 'accessibilityLabel', 'accessibilityHint', 'text', 'hint', 'caption', 'emptyText', 'confirmText', 'cancelText'];

function trChildren(c) {
  if (typeof c === 'string') return tr(c);
  if (Array.isArray(c)) {
    let changed = false;
    const out = c.map((x) => {
      if (typeof x === 'string') {
        const t = tr(x);
        if (t !== x) changed = true;
        return t;
      }
      return x;
    });
    return changed ? out : c;
  }
  return c;
}

// notr: lo que escriben las personas (mensajes del chat, nombres) no se traduce; la prop no llega al componente.
export function translateProps(type, props) {
  if (props && props.notr !== undefined) {
    const { notr, ...rest } = props; // eslint-disable-line no-unused-vars
    return rest;
  }
  if (getLang() === 'es' || !props || typeof type === 'string') return props;
  let next = null;
  for (const k of TEXT_PROPS) {
    const v = props[k];
    if (typeof v === 'string') {
      const t = tr(v);
      if (t !== v) {
        if (!next) next = { ...props };
        next[k] = t;
      }
    }
  }
  if (props.children !== undefined) {
    const c = trChildren(props.children);
    if (c !== props.children) {
      if (!next) next = { ...props };
      next.children = c;
    }
  }
  return next || props;
}

export const Fragment = R.Fragment;
export function jsx(type, props, key) {
  return R.jsx(type, translateProps(type, props), key);
}
export function jsxs(type, props, key) {
  return R.jsxs(type, translateProps(type, props), key);
}
