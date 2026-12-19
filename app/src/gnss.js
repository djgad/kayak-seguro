// v0.6 — Hook que consulta el módulo nativo de satélites cada 2 s mientras la app está en primer plano.
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as Gnss from '../modules/gnss-status';

export function useGnssStatus(enabled = true) {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    if (!enabled || !Gnss.isAvailable) return undefined;
    let iv = null;
    const run = () => {
      Gnss.start();
      setStatus(Gnss.getLast());
      if (!iv) iv = setInterval(() => { Gnss.start(); setStatus(Gnss.getLast()); }, 2000);
    };
    const halt = () => { if (iv) clearInterval(iv); iv = null; Gnss.stop(); };
    if (AppState.currentState !== 'background') run();
    const sub = AppState.addEventListener('change', (st) => (st === 'active' ? run() : halt()));
    return () => { sub.remove(); halt(); };
  }, [enabled]);
  return Gnss.isAvailable ? status : null;
}
