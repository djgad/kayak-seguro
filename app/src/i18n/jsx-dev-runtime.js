// v1.1 — Versión de desarrollo del runtime de JSX traducido (ver jsx-runtime.js).
import * as R from 'react/jsx-dev-runtime';
import { translateProps } from './jsx-runtime';

export const Fragment = R.Fragment;
export function jsxDEV(type, props, key, isStatic, source, self) {
  return R.jsxDEV(type, translateProps(type, props), key, isStatic, source, self);
}
