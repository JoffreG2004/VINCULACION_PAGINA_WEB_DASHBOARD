import { describe, expect, it } from 'vitest';
import { INDICATOR_TEMPLATES } from '../config/indicatorTemplates';
import {
  dependentsOf, indicatorProblem, instantiateTemplate, neededIndicators, parseNumber, rootSources, ruleText,
  sanitizeIndicator, sanitizeIndicators, templateProblem, usesProtectedName,
} from './indicators';
import { fileColumnNames, usedColumnIds } from './savedBoards';

const umbral = { id: 'i1', name: 'Grupo', type: 'threshold', source: 'Valor', cuts: [140], labels: ['Bajo', 'Alto'], missing_label: 'Sin toma' };
const razon = { id: 'i2', name: 'Razón', type: 'ratio', a: 'A', b: 'B', power: 2, b_scale: 100 };
const sobreRazon = { id: 'i3', name: 'Razón (grupos)', type: 'threshold', source: 'Razón', cuts: [18.5, 25], labels: ['a', 'b', 'c'], missing_label: '' };

describe('números escritos por el usuario', () => {
  it('acepta coma o punto decimal y rechaza texto', () => {
    expect(parseNumber('18,5')).toBe(18.5);
    expect(parseNumber('0.85')).toBe(0.85);
    expect(parseNumber(' 140 ')).toBe(140);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('alto')).toBeNull();
    expect(parseNumber('12abc')).toBeNull();
  });
});

describe('validación de un indicador', () => {
  it('un umbral completo no tiene problema', () => {
    expect(indicatorProblem(umbral, ['Valor'])).toBe('');
  });
  it('pide nombre, columna y al menos un corte', () => {
    expect(indicatorProblem({ ...umbral, name: ' ' })).toMatch(/nombre/);
    expect(indicatorProblem({ ...umbral, source: '' })).toMatch(/columna numérica/);
    expect(indicatorProblem({ ...umbral, cuts: [], labels: ['x'] })).toMatch(/al menos un corte/);
  });
  it('no deja usar el nombre de una columna existente ni «Hoja»', () => {
    expect(indicatorProblem({ ...umbral, name: 'Valor' }, ['Valor'])).toMatch(/Ya existe/);
    expect(indicatorProblem({ ...umbral, name: 'Hoja' })).toMatch(/Ya existe/);
  });
  it('los cortes van de menor a mayor y sin repetir', () => {
    expect(indicatorProblem({ ...umbral, cuts: [30, 25], labels: ['a', 'b', 'c'] })).toMatch(/menor a mayor/);
    expect(indicatorProblem({ ...umbral, cuts: [25, 25], labels: ['a', 'b', 'c'] })).toMatch(/menor a mayor/);
    expect(indicatorProblem({ ...umbral, cuts: ['x'] })).toMatch(/números/);
  });
  it('hace falta un nombre por grupo y no pueden repetirse', () => {
    expect(indicatorProblem({ ...umbral, labels: ['Bajo'] })).toMatch(/2 grupos/);
    expect(indicatorProblem({ ...umbral, labels: ['Igual', 'Igual'] })).toMatch(/llamarse igual/);
    expect(indicatorProblem({ ...umbral, missing_label: 'Alto' })).toMatch(/sin dato/);
  });
  it('los cortes según otra columna necesitan valores y la misma cantidad de cortes', () => {
    const porCaso = { ...umbral, cuts: [], by: { column: 'Sexo', cases: [{ values: ['H'], cuts: [0.9] }, { values: ['M'], cuts: [0.85] }] } };
    expect(indicatorProblem(porCaso)).toBe('');
    expect(indicatorProblem({ ...porCaso, by: { column: 'Sexo', cases: [{ values: [], cuts: [0.9] }] } })).toMatch(/al menos un valor/);
    expect(indicatorProblem({ ...porCaso, by: { column: 'Sexo', cases: [{ values: ['H'], cuts: [0.9] }, { values: ['M'], cuts: [] }] } })).toMatch(/misma cantidad/);
  });
  it('una combinación necesita dos condiciones completas y dos grupos', () => {
    const combina = { id: 'c', name: 'TA', type: 'combine', mode: 'any', labels: ['Sí', 'No'],
      conditions: [{ source: 'S', op: '>=', value: 130 }, { source: 'D', op: '>=', value: 80 }] };
    expect(indicatorProblem(combina)).toBe('');
    expect(indicatorProblem({ ...combina, conditions: [combina.conditions[0]] })).toMatch(/columna de cada condición/);
    expect(indicatorProblem({ ...combina, conditions: [combina.conditions[0], { source: 'D', op: '>=', value: '' }] })).toMatch(/número de cada condición/);
    expect(indicatorProblem({ ...combina, labels: ['Sí', ''] })).toMatch(/dos grupos/);
  });
  it('una razón necesita dos columnas y un ajuste mayor que cero', () => {
    expect(indicatorProblem(razon)).toBe('');
    expect(indicatorProblem({ ...razon, b: '' })).toMatch(/dos columnas/);
    expect(indicatorProblem({ ...razon, b_scale: 0 })).toMatch(/mayor que cero/);
  });
});

describe('el corte que se muestra en pantalla', () => {
  it('describe los rangos de un umbral y el grupo sin dato', () => {
    const texto = ruleText(umbral);
    expect(texto).toContain('menor de 140: «Bajo»');
    expect(texto).toContain('140 o más: «Alto»');
    expect(texto).toContain('«Sin toma»');
  });
  it('sin grupo «sin dato» avisa que esos registros quedan fuera', () => {
    expect(ruleText({ ...umbral, missing_label: '' })).toMatch(/quedan fuera/);
  });
  it('describe la razón con su ajuste y la división entre cero', () => {
    const texto = ruleText(razon);
    expect(texto).toContain('«A» ÷ («B» ÷ 100)²');
    expect(texto).toMatch(/cero/);
  });
  it('describe los cortes distintos según otra columna', () => {
    const texto = ruleText({ ...umbral, cuts: [], labels: ['Sin riesgo', 'Alto'], by: { column: 'Sexo', cases: [{ values: ['H'], cuts: [0.9] }] } });
    expect(texto).toContain('Cuando «Sexo» es «H»');
    expect(texto).toContain('0,9 o más: «Alto»');
  });
  it('describe una combinación con «o» o con «y»', () => {
    const combina = { type: 'combine', mode: 'any', labels: ['Sí', 'No'], conditions: [{ source: 'S', op: '>=', value: 130 }, { source: 'D', op: '>=', value: 80 }] };
    expect(ruleText(combina)).toContain('«S» ≥ 130 o «D» ≥ 80');
    expect(ruleText({ ...combina, mode: 'all' })).toContain('«S» ≥ 130 y «D» ≥ 80');
  });
});

describe('columnas que hay detrás de un indicador', () => {
  const todos = [umbral, razon, sobreRazon];
  it('llega a las columnas del archivo a través de otro indicador', () => {
    expect(rootSources(sobreRazon, todos).sort()).toEqual(['A', 'B']);
    expect(rootSources(umbral, todos)).toEqual(['Valor']);
  });
  it('un gráfico lleva solo los indicadores que usa, con los que estos necesitan', () => {
    expect(neededIndicators(todos, ['Razón (grupos)']).map((d) => d.name)).toEqual(['Razón', 'Razón (grupos)']);
    expect(neededIndicators(todos, ['Otra columna'])).toEqual([]);
  });
  it('no se puede quitar un indicador del que depende otro', () => {
    expect(dependentsOf(todos, 'Razón')).toEqual(['Razón (grupos)']);
    expect(dependentsOf(todos, 'Grupo')).toEqual([]);
  });
  it('detecta el uso de una columna con datos personales habilitada, también de forma indirecta', () => {
    expect(usesProtectedName(sobreRazon, todos, new Set(['B']))).toBe(true);
    expect(usesProtectedName(umbral, todos, new Set(['B']))).toBe(false);
  });
  it('un gráfico con indicador cuenta las columnas del archivo para decidir si se guarda', () => {
    const config = { sheet_name: 'H1', x: 'Razón (grupos)', y: 'count', filters: [{ col: 'Grupo' }], indicators: todos };
    expect(fileColumnNames(config).sort()).toEqual(['A', 'B', 'Valor']);
    expect(usedColumnIds(config).sort()).toEqual(['H1::A', 'H1::B', 'H1::Valor']);
  });
});

describe('lo que se guarda en el navegador', () => {
  it('conserva solo los campos de la regla y descarta lo demás', () => {
    const limpio = sanitizeIndicator({ ...umbral, filas: [1, 2, 3], cuts: ['140', 'x'] });
    expect(limpio).toEqual({ id: 'i1', name: 'Grupo', type: 'threshold', source: 'Valor', cuts: [140], labels: ['Bajo', 'Alto'], missing_label: 'Sin toma' });
  });
  it('ignora lo que no tiene forma de indicador y los nombres repetidos', () => {
    expect(sanitizeIndicator({ type: 'otro', name: 'x' })).toBeNull();
    expect(sanitizeIndicator(null)).toBeNull();
    expect(sanitizeIndicators([umbral, { ...umbral, id: 'z' }, 'texto']).length).toBe(1);
    expect(sanitizeIndicators('nada')).toEqual([]);
  });
});

describe('plantillas sugeridas (archivo de configuración)', () => {
  const plantilla = (id) => INDICATOR_TEMPLATES.find((t) => t.id === id);
  it('están las cuatro y ninguna trae columnas elegidas de antemano', () => {
    expect(INDICATOR_TEMPLATES.map((t) => t.id)).toEqual(['glicemia-capilar', 'tension-arterial', 'imc', 'icc']);
    expect(JSON.stringify(INDICATOR_TEMPLATES)).not.toMatch(/"source":"(?!IMC|ICC)[^"]+"/);
  });
  it('no se puede crear hasta asociar todas las columnas', () => {
    expect(templateProblem(plantilla('tension-arterial'), { sistolica: 'TAS' })).toMatch(/diastólica/);
    expect(templateProblem(plantilla('tension-arterial'), { sistolica: 'TA', diastolica: 'TA' })).toMatch(/distinta/);
    expect(templateProblem(plantilla('imc'), { peso: 'P', altura: 'T' })).toMatch(/altura está en/);
    expect(templateProblem(plantilla('icc'), { cintura: 'C', cadera: 'K', sexo: 'S' }, { hombres: ['H'] })).toMatch(/mujeres/);
    expect(templateProblem(plantilla('icc'), { cintura: 'C', cadera: 'K', sexo: 'S' }, { hombres: ['H'], mujeres: ['H'] })).toMatch(/dos grupos/);
  });
  it('glicemia: corte 140 con grupo «Sin toma»', () => {
    const [d] = instantiateTemplate(plantilla('glicemia-capilar'), { valor: 'Mi columna' });
    expect(d).toMatchObject({ type: 'threshold', source: 'Mi columna', cuts: [140], missing_label: 'Sin toma' });
    expect(indicatorProblem(d, ['Mi columna'])).toBe('');
  });
  it('tensión arterial: 130 o más, o 80 o más', () => {
    const [d] = instantiateTemplate(plantilla('tension-arterial'), { sistolica: 'TAS', diastolica: 'TAD' });
    expect(d.mode).toBe('any');
    expect(d.conditions).toEqual([{ source: 'TAS', op: '>=', value: 130 }, { source: 'TAD', op: '>=', value: 80 }]);
  });
  it('IMC: razón peso / altura² y seis grupos con los cortes pedidos', () => {
    const [imc, grupos] = instantiateTemplate(plantilla('imc'), { peso: 'P', altura: 'T' }, {}, { escala: '100' });
    expect(imc).toMatchObject({ type: 'ratio', a: 'P', b: 'T', power: 2, b_scale: 100 });
    expect(grupos.source).toBe('IMC');
    expect(grupos.cuts).toEqual([18.5, 25, 30, 35, 40]);
    expect(grupos.labels).toEqual(['Bajo peso', 'Normal', 'Sobrepeso', 'Obesidad I', 'Obesidad II', 'Obesidad III']);
  });
  it('ICC: corte 0,90 en hombres y 0,85 en mujeres, según los valores que marcó el usuario', () => {
    const [icc, riesgo] = instantiateTemplate(plantilla('icc'), { cintura: 'C', cadera: 'K', sexo: 'S' }, { hombres: ['Masculino'], mujeres: ['Femenino'] });
    expect(icc).toMatchObject({ type: 'ratio', a: 'C', b: 'K', power: 1 });
    expect(riesgo.by).toEqual({ column: 'S', cases: [{ values: ['Masculino'], cuts: [0.9] }, { values: ['Femenino'], cuts: [0.85] }] });
    expect(indicatorProblem(riesgo, [])).toBe('');
  });
  it('si el nombre ya existe se numera y el segundo indicador apunta al nombre nuevo', () => {
    const [imc, grupos] = instantiateTemplate(plantilla('imc'), { peso: 'P', altura: 'T' }, {}, { escala: 1 }, ['IMC']);
    expect(imc.name).toBe('IMC (2)');
    expect(grupos.source).toBe('IMC (2)');
  });
});
