// v1.1 — babel-preset-expo con un runtime de JSX propio (src/i18n/jsx-runtime.js) que traduce los textos
// fijos de las pantallas al inglés cuando se elige ese idioma en Ajustes. En español no cambia nada.
// babel-preset-expo viene dentro de expo (no está en la raíz de node_modules)
const preset = require.resolve('babel-preset-expo', { paths: [require.resolve('expo/package.json')] });

module.exports = function (api) {
  api.cache(true);
  return {
    presets: [[preset, { jsxImportSource: 'ks-i18n' }]],
  };
};
