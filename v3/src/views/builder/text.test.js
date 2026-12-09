import { describe, expect, it } from 'vitest';
import { lowerName, niceName } from './text';

// Comprueba el comportamiento actual de los nombres legibles (sin cambiarlo).
describe('nombres legibles en títulos', () => {
  it('pasa a minúsculas un nombre escrito todo en mayúsculas', () => {
    expect(lowerName('PRECIO (USD)')).toBe('precio (usd)');
  });

  it('respeta las siglas cortas', () => {
    expect(lowerName('IMC')).toBe('IMC');
    expect(niceName('IMC')).toBe('IMC');
  });

  it('solo baja la primera letra cuando el nombre ya mezcla mayúsculas y minúsculas', () => {
    expect(lowerName('Fecha de ingreso')).toBe('fecha de ingreso');
  });

  it('niceName deja la primera letra en mayúscula', () => {
    expect(niceName('CATEGORÍA')).toBe('Categoría');
  });
});
