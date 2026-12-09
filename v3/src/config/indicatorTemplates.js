/**
 * v6 · Plantillas sugeridas de indicadores. ES CONFIGURACIÓN, no parte del motor:
 * se pueden editar, quitar o agregar aquí sin tocar el cálculo.
 *
 * Ninguna se aplica sola: el usuario la elige, indica a mano qué columna de su
 * Excel cumple cada papel (no se adivina por el título) y recién entonces se
 * crea un indicador normal, que puede editar o quitar como cualquier otro.
 *
 * roles:    columnas que el usuario debe asociar. kind: 'num' (número) | 'cat' (categorías).
 * groups:   para un papel de categorías, los grupos de valores que el usuario debe señalar.
 * options:  ajustes simples (por ejemplo, la unidad de una medida).
 * indicators: lo que se crea. Los textos { role: '…' }, { group: '…' } y
 *           { option: '…' } se reemplazan por lo que eligió el usuario.
 */
export const INDICATOR_TEMPLATES = [
  {
    id: 'glicemia-capilar',
    title: 'Glicemia capilar',
    summary: '140 mg/dL o más frente a menos de 140, y «Sin toma» cuando no hay un número.',
    roles: [{ key: 'valor', label: 'Columna con la glicemia capilar (mg/dL)', kind: 'num' }],
    indicators: [
      {
        name: 'Glicemia capilar (corte 140)', type: 'threshold', source: { role: 'valor' },
        cuts: [140], labels: ['Menor de 140 mg/dL', '140 mg/dL o más'], missing_label: 'Sin toma',
      },
    ],
  },
  {
    id: 'tension-arterial',
    title: 'Tensión arterial',
    summary: '130/80 mmHg o más (sistólica de 130 o más, o diastólica de 80 o más) frente a menos de 130/80.',
    roles: [
      { key: 'sistolica', label: 'Columna con la tensión sistólica (mmHg)', kind: 'num' },
      { key: 'diastolica', label: 'Columna con la tensión diastólica (mmHg)', kind: 'num' },
    ],
    indicators: [
      {
        name: 'Tensión arterial (corte 130/80)', type: 'combine', mode: 'any',
        conditions: [
          { source: { role: 'sistolica' }, op: '>=', value: 130 },
          { source: { role: 'diastolica' }, op: '>=', value: 80 },
        ],
        labels: ['130/80 mmHg o más', 'Menor de 130/80 mmHg'],
      },
    ],
  },
  {
    id: 'imc',
    title: 'IMC (peso / altura²)',
    summary: 'Menos de 18,5 Bajo peso · menos de 25 Normal · menos de 30 Sobrepeso · luego Obesidad I, II y III.',
    roles: [
      { key: 'peso', label: 'Columna con el peso (kg)', kind: 'num' },
      { key: 'altura', label: 'Columna con la altura', kind: 'num' },
    ],
    options: [
      {
        key: 'escala', label: 'La altura está en',
        choices: [{ value: 1, label: 'metros (1,65)' }, { value: 100, label: 'centímetros (165)' }],
      },
    ],
    indicators: [
      { name: 'IMC', type: 'ratio', a: { role: 'peso' }, b: { role: 'altura' }, power: 2, b_scale: { option: 'escala' } },
      {
        name: 'IMC (grupos)', type: 'threshold', source: 'IMC',
        cuts: [18.5, 25, 30, 35, 40],
        labels: ['Bajo peso', 'Normal', 'Sobrepeso', 'Obesidad I', 'Obesidad II', 'Obesidad III'],
      },
    ],
  },
  {
    id: 'icc',
    title: 'ICC (cintura / cadera)',
    summary: 'Riesgo «Alto» si es 0,90 o más en hombres, o 0,85 o más en mujeres.',
    roles: [
      { key: 'cintura', label: 'Columna con la cintura', kind: 'num' },
      { key: 'cadera', label: 'Columna con la cadera (misma unidad que la cintura)', kind: 'num' },
      {
        key: 'sexo', label: 'Columna que distingue hombres y mujeres', kind: 'cat',
        groups: [
          { key: 'hombres', label: 'Valores que corresponden a hombres' },
          { key: 'mujeres', label: 'Valores que corresponden a mujeres' },
        ],
      },
    ],
    indicators: [
      { name: 'ICC', type: 'ratio', a: { role: 'cintura' }, b: { role: 'cadera' }, power: 1, b_scale: 1 },
      {
        name: 'ICC (riesgo)', type: 'threshold', source: 'ICC', cuts: [],
        labels: ['Sin riesgo alto', 'Alto'],
        by: {
          column: { role: 'sexo' },
          cases: [
            { values: { group: 'hombres' }, cuts: [0.9] },
            { values: { group: 'mujeres' }, cuts: [0.85] },
          ],
        },
      },
    ],
  },
];
