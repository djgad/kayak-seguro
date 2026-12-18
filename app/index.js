import { registerRootComponent } from 'expo';

// Registra la tarea de ubicación en segundo plano (TaskManager.defineTask) al arrancar,
// también cuando Android despierta la app sólo para entregar posiciones.
import './src/location';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
