import { describe, expect, it } from 'vitest';
import {
  FILTER_LIMIT_TEXT, MAX_FILTERS, activeFilters, canAddFilter, filterLabel, isFilterActive,
  numberTextProblem, orderedRange, parseNumberText, plainText, rangeHint, rangeWarning, searchOptions, showNumber,
} from './filters';
import { describeFilters, newFilter, toPayload } from './useChartBuilder';

// Columnas de ejemplo: los nombres no importan, solo el tipo de cada una.
const grupo = { name: 'Grupo', inferred_type: 'categorical', values: ['Árbol', 'Río', 'Montaña', 'Camión', 'arbusto'] };
const medida = { name: 'Medida', inferred_type: 'numeric', min: 12, max: 98 };
const dia = { name: 'Día', inferred_type: 'date', min: '2024-01-03', max: '2024-08-20' };
const sinLimites = { name: 'Otra medida', inferred_type: 'numeric' };
const cols = { Grupo: grupo, Medida: medida, 'Día': dia, 'Otra medida': sinLimites };

const cat = (values, op = 'in') => ({ id: 1, col: 'Grupo', op, values, value: '', value2: '' });
const num = (op, value, value2 = '') => ({ id: 2, col: 'Medida', op, values: [], value, value2 });
const fecha = (op, value, value2 = '') => ({ id: 3, col: 'Día', op, values: [], value, value2 });

describe('cuándo un filtro está activo', () => {
  it('uno de categorías necesita al menos un valor elegido', () => {
    expect(isFilterActive(cat([]), grupo)).toBe(false);
    expect(isFilterActive(cat(['Río']), grupo)).toBe(true);
    expect(isFilterActive(cat(['Río'], 'not_in'), grupo)).toBe(true);
  });

  it('uno numérico necesita un número; «entre» necesita los dos', () => {
    expect(isFilterActive(num('gte', ''), medida)).toBe(false);
    expect(isFilterActive(num('gte', '20'), medida)).toBe(true);
    expect(isFilterActive(num('between', '20'), medida)).toBe(false);
    expect(isFilterActive(num('between', '20', '40'), medida)).toBe(true);
    expect(isFilterActive(num('gte', 'abc'), medida)).toBe(false);
  });

  it('uno de fechas necesita una fecha AAAA-MM-DD; «entre» necesita las dos', () => {
    expect(isFilterActive(fecha('gte', ''), dia)).toBe(false);
    expect(isFilterActive(fecha('gte', '2024-02-01'), dia)).toBe(true);
    expect(isFilterActive(fecha('between', '2024-02-01'), dia)).toBe(false);
    expect(isFilterActive(fecha('between', '2024-02-01', '2024-03-01'), dia)).toBe(true);
    expect(isFilterActive(fecha('lte', '01/02/2024'), dia)).toBe(false);
  });

  it('sin columna, o con una operación que no corresponde al tipo, no está activo', () => {
    expect(isFilterActive(cat(['Río']), undefined)).toBe(false);
    expect(isFilterActive(null, grupo)).toBe(false);
    expect(isFilterActive(fecha('gt', '2024-02-01'), dia)).toBe(false);
    expect(isFilterActive({ ...cat(['Río']), op: 'gte' }, grupo)).toBe(false);
  });

  it('un filtro recién creado todavía no está activo', () => {
    expect(isFilterActive(newFilter(grupo), grupo)).toBe(false);
    expect(isFilterActive(newFilter(medida), medida)).toBe(false);
    expect(isFilterActive(newFilter(dia), dia)).toBe(false);
  });
});

describe('texto de la etiqueta', () => {
  it('categorías: «es» y «no es», con los valores elegidos', () => {
    expect(filterLabel(cat(['Árbol', 'Río']), grupo)).toBe('Grupo es Árbol, Río');
    expect(filterLabel(cat(['Río'], 'not_in'), grupo)).toBe('Grupo no es Río');
  });

  it('resume cuando hay más de tres valores', () => {
    expect(filterLabel(cat(['Árbol', 'Río', 'Montaña']), grupo)).toBe('Grupo es Árbol, Río, Montaña');
    expect(filterLabel(cat(['Árbol', 'Río', 'Montaña', 'Camión', 'arbusto']), grupo))
      .toBe('Grupo es Árbol, Río, Montaña y 2 más');
  });

  it('números: cada operación con palabras y coma decimal', () => {
    expect(filterLabel(num('between', '20', '40'), medida)).toBe('Medida entre 20 y 40');
    expect(filterLabel(num('gte', '20'), medida)).toBe('Medida desde 20');
    expect(filterLabel(num('gt', '20.5'), medida)).toBe('Medida mayor que 20,5');
    expect(filterLabel(num('lte', '40'), medida)).toBe('Medida hasta 40');
    expect(filterLabel(num('lt', '40'), medida)).toBe('Medida menor que 40');
    expect(filterLabel(num('eq', '33'), medida)).toBe('Medida igual a 33');
  });

  it('fechas: desde, hasta y entre', () => {
    expect(filterLabel(fecha('gte', '2024-01-01'), dia)).toBe('Día desde 2024-01-01');
    expect(filterLabel(fecha('lte', '2024-06-30'), dia)).toBe('Día hasta 2024-06-30');
    expect(filterLabel(fecha('between', '2024-02-01', '2024-03-01'), dia)).toBe('Día entre 2024-02-01 y 2024-03-01');
  });

  it('un rango escrito al revés se lee ordenado, como lo aplica el servidor', () => {
    expect(filterLabel(num('between', '40', '20'), medida)).toBe('Medida entre 20 y 40');
    expect(filterLabel(fecha('between', '2024-03-01', '2024-02-01'), dia)).toBe('Día entre 2024-02-01 y 2024-03-01');
  });

  it('un filtro incompleto no tiene etiqueta', () => {
    expect(filterLabel(cat([]), grupo)).toBe('');
    expect(filterLabel(num('between', '20'), medida)).toBe('');
  });

  it('lista solo los filtros activos, en orden y con su identificador', () => {
    const filters = [cat([]), num('gte', '20'), fecha('between', '2024-02-01'), { ...cat(['Río']), id: 9 },
      { id: 10, col: 'Ya no existe', op: 'in', values: ['x'] }];
    expect(activeFilters(filters, cols)).toEqual([
      { id: 2, col: 'Medida', text: 'Medida desde 20' },
      { id: 9, col: 'Grupo', text: 'Grupo es Río' },
    ]);
    expect(activeFilters(undefined, cols)).toEqual([]);
  });
});

describe('mínimo y máximo de la columna', () => {
  it('se muestran cuando se conocen', () => {
    expect(rangeHint(medida)).toBe('Valores entre 12 y 98');
    expect(rangeHint(dia)).toBe('Fechas entre 2024-01-03 y 2024-08-20');
    expect(rangeHint({ ...medida, min: 0.5, max: 1234.25 })).toBe('Valores entre 0,5 y 1234,25');
  });

  it('no se inventan cuando faltan o la columna es de categorías', () => {
    expect(rangeHint(sinLimites)).toBe('');
    expect(rangeHint({ ...medida, max: null })).toBe('');
    expect(rangeHint(grupo)).toBe('');
    expect(rangeHint(undefined)).toBe('');
  });

  it('acepta el mínimo 0', () => {
    expect(rangeHint({ ...medida, min: 0, max: 5 })).toBe('Valores entre 0 y 5');
  });
});

describe('validación del rango', () => {
  it('sin aviso cuando está dentro de lo que hay o aún no se escribe nada', () => {
    expect(rangeWarning(num('between', '20', '40'), medida)).toBe('');
    expect(rangeWarning(num('gte', '12'), medida)).toBe('');
    expect(rangeWarning(num('lte', '98'), medida)).toBe('');
    expect(rangeWarning(num('gte', ''), medida)).toBe('');
    expect(rangeWarning(cat(['Río']), grupo)).toBe('');
  });

  it('avisa del rango al revés y dice cómo se usará', () => {
    expect(rangeWarning(num('between', '40', '20'), medida))
      .toBe('El primer valor es mayor que el segundo: se usará el rango entre 20 y 40.');
    expect(rangeWarning(fecha('between', '2024-03-01', '2024-02-01'), dia))
      .toBe('El primer valor es mayor que el segundo: se usará el rango entre 2024-02-01 y 2024-03-01.');
  });

  it('un rango de un solo valor (los dos iguales) no está al revés', () => {
    expect(rangeWarning(num('between', '30', '30'), medida)).toBe('');
  });

  it('avisa cuando un valor queda fuera del mínimo y máximo', () => {
    expect(rangeWarning(num('gte', '120'), medida))
      .toBe('120 queda fuera de los valores de esta columna (entre 12 y 98).');
    expect(rangeWarning(num('lt', '5'), medida))
      .toBe('5 queda fuera de los valores de esta columna (entre 12 y 98).');
    expect(rangeWarning(num('between', '5', '120'), medida))
      .toBe('5 y 120 quedan fuera de los valores de esta columna (entre 12 y 98).');
    expect(rangeWarning(fecha('gte', '2025-01-01'), dia))
      .toBe('2025-01-01 queda fuera de las fechas de esta columna (entre 2024-01-03 y 2024-08-20).');
  });

  it('sin mínimo y máximo conocidos solo puede avisar del rango al revés', () => {
    expect(rangeWarning({ ...num('gte', '9999'), col: 'Otra medida' }, sinLimites)).toBe('');
    expect(rangeWarning({ ...num('between', '9', '1'), col: 'Otra medida' }, sinLimites)).not.toBe('');
  });
});

describe('números escritos con coma o punto', () => {
  it('acepta coma o punto y entrega el número con punto', () => {
    expect(parseNumberText('12,5')).toBe('12.5');
    expect(parseNumberText('12.5')).toBe('12.5');
    expect(parseNumberText(' 40 ')).toBe('40');
    expect(parseNumberText('-3,25')).toBe('-3.25');
    expect(parseNumberText(',5')).toBe('.5');
    expect(parseNumberText('12,')).toBe('12');
    expect(parseNumberText('+7')).toBe('7');
  });

  it('rechaza lo que no es un número simple', () => {
    expect(parseNumberText('')).toBe('');
    expect(parseNumberText('abc')).toBe('');
    expect(parseNumberText('1.234,5')).toBe('');
    expect(parseNumberText('12 kg')).toBe('');
    expect(parseNumberText('-')).toBe('');
  });

  it('avisa solo cuando lo escrito ya no puede ser un número', () => {
    expect(numberTextProblem('')).toBe('');
    expect(numberTextProblem('-')).toBe('');
    expect(numberTextProblem('12,5')).toBe('');
    expect(numberTextProblem('12 kg')).not.toBe('');
    expect(numberTextProblem('1.234,5')).not.toBe('');
  });

  it('muestra los números con coma decimal', () => {
    expect(showNumber('12.5')).toBe('12,5');
    expect(showNumber(40)).toBe('40');
    expect(showNumber('')).toBe('');
    expect(showNumber(0)).toBe('0');
  });
});

describe('máximo de filtros', () => {
  const lista = (n) => Array.from({ length: n }, (_, i) => cat(['Río'], i % 2 ? 'in' : 'not_in'));

  it('el máximo es 10, igual que acepta el servidor', () => {
    expect(MAX_FILTERS).toBe(10);
  });

  it('se puede agregar hasta tener 10', () => {
    expect(canAddFilter([])).toBe(true);
    expect(canAddFilter(lista(9))).toBe(true);
    expect(canAddFilter(lista(10))).toBe(false);
    expect(canAddFilter(lista(11))).toBe(false);
    expect(canAddFilter(undefined)).toBe(true);
  });

  it('el aviso dice el máximo y qué hacer', () => {
    expect(FILTER_LIMIT_TEXT).toBe('Llegaste al máximo de 10 filtros. Quita uno para agregar otro.');
  });
});

describe('búsqueda dentro de una lista de valores', () => {
  it('no distingue mayúsculas ni tildes', () => {
    expect(searchOptions(grupo.values, 'arb')).toEqual(['Árbol', 'arbusto']);
    expect(searchOptions(grupo.values, 'RIO')).toEqual(['Río']);
    expect(searchOptions(grupo.values, 'montana')).toEqual(['Montaña']);
    expect(searchOptions(['camion', 'Avión'], 'ión')).toEqual(['camion', 'Avión']);
  });

  it('sin texto devuelve todo; sin coincidencias, nada', () => {
    expect(searchOptions(grupo.values, '')).toEqual(grupo.values);
    expect(searchOptions(grupo.values, '   ')).toEqual(grupo.values);
    expect(searchOptions(grupo.values, 'zzz')).toEqual([]);
    expect(searchOptions(undefined, 'a')).toEqual([]);
  });

  it('conserva el orden original y busca en cualquier parte del texto', () => {
    expect(searchOptions(['Zona norte', 'Zona sur', 'Norte chico'], 'norte')).toEqual(['Zona norte', 'Norte chico']);
  });

  it('plainText quita tildes, mayúsculas y espacios de los extremos', () => {
    expect(plainText('  ÁÉÍÓÚ Ñandú ')).toBe('aeiou nandu');
  });
});

describe('el pedido al servidor no cambia', () => {
  it('un filtro se envía con las mismas claves y formatos de siempre', () => {
    const cfg = { sheet_name: 'Hoja', chart: 'bar', x: 'Grupo', y: 'count', filters: [
      cat(['Río', 'Árbol'], 'not_in'), num('between', parseNumberText('12,5'), parseNumberText('40')), fecha('gte', '2024-02-01'),
    ] };
    expect(toPayload('f1', cfg).filters).toEqual([
      { col: 'Grupo', op: 'not_in', values: ['Río', 'Árbol'], value: null, value2: null },
      { col: 'Medida', op: 'between', values: [], value: '12.5', value2: '40' },
      { col: 'Día', op: 'gte', values: [], value: '2024-02-01', value2: null },
    ]);
  });
});

describe('rango escrito al revés: etiqueta y subtítulo dicen lo mismo', () => {
  const medida = { name: 'Medida', inferred_type: 'numeric', min: 1, max: 99 };
  const dia = { name: 'Día', inferred_type: 'date', min: '2024-01-01', max: '2024-12-31' };
  const cols = { Medida: medida, 'Día': dia };
  const alReves = { id: 1, col: 'Medida', op: 'between', values: [], value: '40', value2: '12.5' };
  const fechasAlReves = { id: 2, col: 'Día', op: 'between', values: [], value: '2024-06-30', value2: '2024-02-01' };

  it('orderedRange devuelve menor y mayor, o null si falta un valor', () => {
    expect(orderedRange(alReves, medida)).toEqual(['12,5', '40']);
    expect(orderedRange({ ...alReves, value: '12.5', value2: '40' }, medida)).toEqual(['12,5', '40']);
    expect(orderedRange(fechasAlReves, dia)).toEqual(['2024-02-01', '2024-06-30']);
    expect(orderedRange({ ...alReves, value2: '' }, medida)).toBeNull();
    expect(orderedRange({ col: 'Estado', op: 'in', values: ['a'] }, { name: 'Estado', inferred_type: 'categorical' })).toBeNull();
  });

  it('el subtítulo del gráfico muestra el mismo rango ordenado que la etiqueta', () => {
    const [subtitulo, subtituloFechas] = describeFilters([alReves, fechasAlReves], cols);
    expect(subtitulo).toBe('Medida entre 12,5 y 40');
    expect(subtitulo).toBe(filterLabel(alReves, medida));
    expect(subtituloFechas).toBe('Día entre 2024-02-01 y 2024-06-30');
    expect(subtituloFechas).toBe(filterLabel(fechasAlReves, dia));
  });

  it('un gráfico guardado con el rango al revés se abre igual: lo guardado no cambia, solo cómo se lee', () => {
    const guardado = JSON.parse(JSON.stringify({ filters: [alReves] }));
    expect(describeFilters(guardado.filters, cols)).toEqual(['Medida entre 12,5 y 40']);
    expect(guardado.filters[0]).toMatchObject({ value: '40', value2: '12.5' });
  });

  it('un rango a medio escribir se sigue mostrando como antes', () => {
    expect(describeFilters([{ ...alReves, value2: '' }], cols)).toEqual(['Medida entre 40 y …']);
  });
});

describe('un valor que no es número da un mensaje claro', () => {
  it('dice qué pasa, cómo escribirlo y que el filtro no se aplica', () => {
    const aviso = numberTextProblem('12 kg');
    expect(aviso).toContain('no es un número');
    expect(aviso).toContain('coma o punto');
    expect(aviso).toContain('12,5');
    expect(aviso).toContain('no se aplica');
  });

  it('acepta coma o punto y no avisa mientras se empieza a escribir', () => {
    ['12,5', '12.5', ' 40 ', '-3', '', '-', ','].forEach((t) => expect(numberTextProblem(t)).toBe(''));
    expect(parseNumberText('12,5')).toBe('12.5');
    expect(parseNumberText('abc')).toBe(''); // lo que no es número no llega al servidor
  });
});
