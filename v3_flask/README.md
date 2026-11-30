# Panel de Análisis · Vinculación — **v3**

Versión 3 del prototipo. La versión anterior sigue intacta en la carpeta principal del repositorio.

## Novedades de la v3

1. **Colores distintos por grupo.** Los gráficos usan 12 colores bien diferenciados (azul, naranja,
   turquesa, amarillo, rosa, verde, violeta, rojo…) para que cada grupo se distinga aunque haya muchos.
2. **Constructor de gráficos tipo Power BI** (menú *Crear gráfico*):
   - **Tipo de gráfico:** barras, barras horizontales, apiladas, líneas, circular, mapa de calor y tabla.
   - **Eje X:** qué comparar (ej. Ciudad). Las columnas numéricas se agrupan en rangos (Edad → 18–29, 30–44…)
     y las fechas por mes.
   - **Valor Y:** cantidad de registros o una columna numérica con promedio, suma, mediana, mínimo o máximo.
   - **Dividir por (leyenda):** parte el gráfico con otra columna (ej. Sexo, Diagnóstico).
   - **Filtros:** ej. *Edad ≥ 60* y *Ciudad es Loja, Quito o Cuenca*.
   - **Top N y orden:** ej. Top 10 de mayor a menor.
   - El gráfico se genera solo al cambiar cualquier opción. Se puede ver como tabla o exportar a PNG.
3. **Ideas de análisis:** propuestas automáticas según las columnas del archivo (Top 10 de adultos mayores
   por ciudad, diagnóstico por ciudad, grupos de edad por sexo, tendencia mensual, mapa de calor…),
   para llevarle opciones al doctor.
4. **Mi tablero:** se guardan los gráficos elegidos para armar la propuesta; se pueden editar, exportar o quitar.
5. **Ayuda «¿Cómo funciona?»** con un ejemplo que se carga con un clic.

## Privacidad

- Nombres, cédulas, teléfonos, correos, médicos responsables, códigos, etc. se eliminan en el servidor
  apenas se lee el archivo: **nunca llegan al navegador**, ni siquiera el nombre de esas columnas.
- Para poder cruzar columnas, el servidor conserva **en memoria (no en disco)** solo las columnas limpias,
  **30 minutos** y **únicamente para la sesión** de quien subió el archivo.
- Al navegador solo llegan resultados agrupados. Cualquier grupo con **menos de 3 personas se oculta**
  (aparece como «<3»).
- Protecciones: token anti-CSRF, verificación de origen, límite de solicitudes, cabeceras de seguridad (CSP),
  validación estricta de cada consulta (solo columnas, operaciones y valores conocidos; sin `eval`).

## Ejecutar

Ver `COMPILACION.md` (mismas librerías que la versión anterior).
