// v1.1 — Configuración de Metro de Expo, más el alias 'ks-i18n' → src/i18n (runtime de JSX que traduce).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  'ks-i18n': path.resolve(__dirname, 'src/i18n'),
};
module.exports = config;
