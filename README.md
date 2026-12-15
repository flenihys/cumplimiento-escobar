# Cumplimiento técnico · FLENI Escobar

App (raíz y pdfjs/) para GitHub Pages; servidor/ es el respaldo del Apps Script. config.js lleva la URL /exec.

## V3 (app 3.0.0 · servidor 3.0.0)

Orden de instalación:
1. Apps Script: reemplazar Code.gs por servidor/Code.gs y guardar.
2. Ejecutar `instalar()` una vez desde el editor (crea las hojas "Gestiones" y "Evolucion", agrega la columna "vence_el" en Registros e instala el respaldo mensual). No toca lo cargado.
3. Implementar › Administrar implementaciones › editar › Nueva versión.
4. GitHub: subir index.html y sw.js.

Novedades:
- Hoy: cada usuario ve primero lo suyo (temas donde figura en "Avisar a" y sus NC).
- En gestión: presupuesto, proveedor, monto, fecha prevista y nota. Sigue contando como vencido; pausa los mails hasta la fecha prevista; los cambios de fecha piden motivo; se cierra solo al cargar el documento.
- Vencimiento propio del certificado ("válido hasta"): manda sobre la frecuencia.
- Rol Consulta: ve todo, no carga ni cambia nada.
- Carpeta para inspección (PDF con links a Drive) y Evolución del cumplimiento en el Informe.
- Respaldo mensual (día 1, 4 h): copia de la planilla en Drive › Cumplimiento tecnico › Respaldos (quedan 12) y guarda el % del mes en la hoja Evolucion.

## 3.1 (app 3.1.1 · servidor 3.1.0)
- Notas en cada tema (bitácora), varios archivos por registro (informe técnico, mediciones, factura…) y buscador general (lupa arriba).
- Íconos de línea en lugar de emojis.
- Instalación: reemplazar Code.gs, ejecutar instalar() una vez (agrega la hoja "Notas" y la columna "adjuntos"), Nueva versión, y subir index.html + sw.js.
- 3.1.1: Guía de uso dentro de la app (Más › Guía de uso), según el rol.
