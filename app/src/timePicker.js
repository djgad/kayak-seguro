// Selector de hora nativo de Android envuelto en una promesa.
// Resuelve con un Date (sólo importan hora y minutos) o null si el usuario cancela.
import { Platform } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';

export function pickTime(initial) {
  return new Promise((resolve) => {
    if (Platform.OS !== 'android') {
      // Prototipo sólo Android: en otras plataformas se usa el valor sugerido.
      resolve(initial);
      return;
    }
    DateTimePickerAndroid.open({
      value: initial,
      mode: 'time',
      is24Hour: true,
      positiveButton: { label: 'Aceptar' },
      negativeButton: { label: 'Cancelar' },
      onValueChange: (_event, date) => resolve(date || null),
      onDismiss: () => resolve(null),
      onError: () => resolve(null),
    });
  });
}
