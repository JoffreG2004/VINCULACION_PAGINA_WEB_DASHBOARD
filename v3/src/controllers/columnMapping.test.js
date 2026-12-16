import { describe, expect, it } from 'vitest';
import {
  activeMapping, aliasesOf, columnWarning, healthIndicators, heightScale, mergeHealthIndicators, normTitle,
  readLearned, rememberTitles, roleOf, sanitizeMapping, savableMapping, sheetProblems, suggestMapping,
} from './columnMapping';
import { rootSources, ruleText, sanitizeIndicators, usesProtectedName } from './indicators';
import { fileColumnNames } from './savedBoards';

const num = (name, min = 60, max = 140) => ({ name, inferred_type: 'numeric', min, max });
const cat = (name) => ({ name, inferred_type: 'categorical', values: ['a', 'b'] });
const free = (name) => ({ name, inferred_type: 'text_id' });
const memory = (initial = {}) => {
  const data = { ...initial };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, data };
};

describe('sugerir el mapeo con títulos que varían', () => {
  it('reconoce el mismo dato con títulos distintos en cada hoja', () => {
    const { mapping, from } = suggestMapping([
      { sheet: 'A', columns: [num('EDAD'), num('T.A SISTOLICA'), num('T.A DIASTOLICA'), num('GLICEMIA'), free('HACE CÚANTO TIEMPO COMIÓ?')] },
      { sheet: 'B', columns: [num('Edad (años)'), num('TA SISTÓLICA'), num('Presión mínima'), num('Glucosa mg/dl'), cat('HORA DE ULTIMA COMIDA'), num('Altura (m)'), num('Peso (kg)'), cat('Género')] },
    ]);
    expect(mapping.A).toEqual({ edad: 'EDAD', sistolica: 'T.A SISTOLICA', diastolica: 'T.A DIASTOLICA', glicemia: 'GLICEMIA', comida: 'HACE CÚANTO TIEMPO COMIÓ?' });
    expect(mapping.B).toEqual({
      edad: 'Edad (años)', sistolica: 'TA SISTÓLICA', diastolica: 'Presión mínima', glicemia: 'Glucosa mg/dl',
      comida: 'HORA DE ULTIMA COMIDA', talla: 'Altura (m)', peso: 'Peso (kg)', sexo: 'Género',
    });
    expect(from.A.edad).toBe('title');
  });

  it('no sugiere por parecido cuando el tipo no sirve ni inventa lo desconocido', () => {
    const { mapping } = suggestMapping([{ sheet: 'A', columns: [cat('Glicemia'), num('Valor 1'), num('Comunidad'), num('Novedad')] }]);
    expect(mapping.A).toEqual({});
  });

  it('recuerda un título raro después de que el usuario lo confirma', () => {
    const storage = memory();
    rememberTitles(storage, { A: { glicemia: 'HGT-2' } });
    const { mapping, from } = suggestMapping([{ sheet: 'Z', columns: [num('Glucosa vieja'), num('hgt 2')] }], readLearned(storage));
    expect(mapping.Z.glicemia).toBe('hgt 2');
    expect(from.Z.glicemia).toBe('known');
    // si después lo confirma como otra cosa, manda lo último
    rememberTitles(storage, { A: { peso: 'HGT 2' } });
    expect(readLearned(storage)).toEqual({ glicemia: [], peso: ['hgt 2'] });
  });

  it('un almacenamiento dañado no rompe nada', () => {
    expect(readLearned(memory({ 'dashboard-medico.mapeo.v1': '{mal' }))).toEqual({});
    expect(sanitizeMapping({ A: { edad: 'E', inventado: 'x', sexo: 4 }, B: null })).toEqual({ A: { edad: 'E' } });
  });

  it('normTitle quita tildes, mayúsculas y puntuación', () => expect(normTitle(' T.A  SISTÓLICA ')).toBe('t a sistolica'));
});

describe('mapeo en el archivo cargado', () => {
  const groups = [{ sheet: 'A', columns: [num('EDAD', 1, 90), num('SIS', 11, 190), num('DIA', 40, 110), num('GLU', 0, 300)] }];

  it('lo que ya no existe en otro Excel deja de valer', () => {
    expect(activeMapping({ A: { edad: 'EDAD', peso: 'PESO' }, Otra: { edad: 'EDAD' } }, groups)).toEqual({ A: { edad: 'EDAD' } });
  });

  it('avisa valores imposibles, columnas repetidas y presiones al revés', () => {
    expect(columnWarning(num('SIS', 11, 190), 'sistolica')).toContain('valores imposibles (11)');
    expect(columnWarning(num('X', 4, 9), 'glicemia')).toContain('no parecen de glicemia');
    expect(columnWarning(num('SIS', 90, 190), 'sistolica')).toBe('');
    expect(sheetProblems({ edad: 'EDAD', peso: 'EDAD' }, groups[0].columns)[0]).toMatchObject({ block: true });
    expect(sheetProblems({ sistolica: 'DIA', diastolica: 'SIS' }, [num('SIS', 90, 190), num('DIA', 40, 110)])[0]).toMatchObject({ block: false });
  });

  it('en la unión las columnas ya llevan el nombre común', () => {
    const mapping = { A: { edad: 'EDAD' } };
    expect(roleOf('EDAD', 'A', mapping)).toBe('edad');
    expect(roleOf('Edad', 'unión', mapping)).toBe('edad');
    expect(roleOf('Edad', 'A', mapping)).toBe(null);
  });

  it('no guarda columnas con datos personales habilitadas', () => {
    expect(savableMapping({ A: { edad: 'EDAD', lugar: 'DIRECCIÓN' } }, new Set(['A::DIRECCIÓN']))).toEqual({ A: { edad: 'EDAD' } });
  });
});

describe('rangos de salud que salen del mapeo', () => {
  const groups = [
    { sheet: 'A', columns: [num('S'), num('D'), num('G'), num('P', 40, 90), num('T', 1.4, 1.8)] },
    { sheet: 'B', columns: [num('Sis'), num('Dia'), num('P2', 40, 90), num('T2', 1.5, 1.9)] },
  ];
  const mapping = {
    A: { sistolica: 'S', diastolica: 'D', glicemia: 'G', comida: 'Comió', peso: 'P', talla: 'T' },
    B: { sistolica: 'Sis', diastolica: 'Dia', peso: 'P2', talla: 'T2' },
  };

  it('crea presión, diabetes e IMC y sobrevive a guardarse', () => {
    const list = healthIndicators(mapping, groups);
    expect(list.map((d) => d.name)).toEqual(['Nivel de presión', 'Indicio de diabetes', 'IMC calculado', 'Estado nutricional (IMC)']);
    expect(list[0].aliases).toEqual({ 'Presión sistólica': { A: 'S', B: 'Sis' }, 'Presión diastólica': { A: 'D', B: 'Dia' } });
    expect(sanitizeIndicators(JSON.parse(JSON.stringify(list)))).toEqual(list);
    list.filter((d) => d.parts).forEach((d) => d.parts.forEach((p) => expect(p.cuts).toHaveLength(d.labels.length - 1)));
  });

  it('sin la presión baja no hay nivel de presión, y sin última comida no depende del ayuno', () => {
    expect(healthIndicators({ A: { sistolica: 'S' } }, groups)).toEqual([]);
    expect(healthIndicators({ A: { glicemia: 'G' } }, groups)[0].by).toBeUndefined();
  });

  it('no calcula el IMC si unas hojas están en metros y otras en centímetros', () => {
    const mixed = [groups[0], { sheet: 'B', columns: [num('P2', 40, 90), num('T2', 140, 190)] }];
    expect(heightScale(mapping, mixed)).toBe(null);
    expect(healthIndicators(mapping, mixed).map((d) => d.name)).not.toContain('IMC calculado');
  });

  it('volver a mapear reemplaza los rangos y respeta los indicadores propios', () => {
    const own = { id: 'x', name: 'Mío', type: 'threshold', source: 'G', cuts: [1], labels: ['a', 'b'], missing_label: '' };
    const first = mergeHealthIndicators([own], mapping, groups);
    const again = mergeHealthIndicators(first, { A: { glicemia: 'G' } }, groups);
    expect(again.map((d) => d.name)).toEqual(['Mío', 'Indicio de diabetes']);
  });

  it('explica los rangos en palabras, sin nombrar un grupo que no aplica', () => {
    const text = ruleText(healthIndicators(mapping, groups)[1]);
    expect(text).toContain('de 100 a menos de 126 «Posible prediabetes»');
    expect(text).toContain('200 o más «Posible indicio de diabetes»');
    expect(text.match(/Posible prediabetes/g)).toHaveLength(1);
  });

  it('para recuperar un gráfico de una hoja busca el título real, y protege los datos personales', () => {
    const indicators = healthIndicators(mapping, groups);
    expect(rootSources(indicators[0], indicators, 'B')).toEqual(['Sis', 'Dia']);
    expect(fileColumnNames({ sheet_name: 'A', x: 'Nivel de presión', y: 'count', series: '', filters: [], indicators })).toEqual(['S', 'D']);
    expect(usesProtectedName(indicators[3], indicators, new Set(['P2']))).toBe(true);
    expect(aliasesOf(mapping)['Última comida']).toBeUndefined();
  });
});
