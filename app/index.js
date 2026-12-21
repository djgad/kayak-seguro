import { registerRootComponent } from 'expo';

// Registra la tarea de ubicación en segundo plano (TaskManager.defineTask) al arrancar,
// también cuando Android despierta la app sólo para entregar posiciones.
import './src/location';

// v0.8: Root aplica el modo nocturno guardado y después carga App.js (ver src/Root.js).
import Root from './src/Root';

// registerRootComponent calls AppRegistry.registerComponent('main', () => Root);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(Root);
