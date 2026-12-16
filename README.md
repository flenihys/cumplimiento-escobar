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

## 3.2 (app 3.2.0 · servidor 3.2.0) · Equipos
- Instalación: reemplazar Code.gs, ejecutar `instalar()` una vez (crea la hoja "Equipos" y agrega columnas "por_equipo" y "tipo_equipo" en Temas, y "equipos" y "grupo" en Registros), Nueva versión, y subir index.html + sw.js.
- Después, en cada tema que corresponda (ej. Prueba hidráulica de calderas, Mantenimiento de grupo electrógeno, Mantenimiento de TGBT): Frecuencia y avisos → "¿Se lleva por equipo?" = Sí y elegir el tipo.
- Equipos (Más › Equipos): ficha con datos generales, datos técnicos (opcionales, editables por tipo en Administración), foto de la placa, notas, historial y QR propio.
- Al cargar: elegir "Todos" (un certificado para todos) o el equipo puntual. El tema toma el peor estado de sus equipos.
- Un documento con varias fechas o que vale para otros temas: se crea un registro por fecha y por tema con el mismo archivo; en el historial se ve agrupado.
- "N° de habilitación" de calderas: organismo a verificar.

## 3.3 (app 3.3.0 · servidor 3.3.0) · Edificio CR / Edificio CIM
- Instalación: reemplazar Code.gs, ejecutar `instalar()` una vez (agrega "edificios" y "frec_edificio" en Temas, y "edificio" en Registros, Gestiones, NoConformidades y Equipos), Nueva versión, y subir index.html + sw.js.
- Después: Administración › Edificios. Tildar CR y/o CIM en cada tema y, si es en los dos, la frecuencia de cada uno. Los temas sin edificio se ven en los dos (no se renombra ni se une nada).
- Registros viejos: los de temas de un solo edificio se asignan solos. Los de temas de los dos quedan "para clasificar" (CR, CIM o los dos) y, mientras tanto, cuentan para ambos.
- Arriba de todo: Edificio CR | Edificio CIM | Todo. Cambia Hoy, Temas, Matriz, Plan, Informe, Carpeta para inspección y Etiquetas.
- Al cargar un tema que se hace en los dos: se elige el edificio (o "Los dos edificios" si un mismo informe cubre ambos). Gestiones, no conformidades y equipos también llevan edificio.
- Mails de aviso: a todos, de los dos edificios, marcando [Edificio CR] o [Edificio CIM].

## 3.3.1 (app 3.3.1 · servidor 3.3.1) · Archivos .zip
- Instalación: reemplazar Code.gs, Nueva versión, y subir index.html + sw.js. No hace falta ejecutar instalar().
- Al elegir un .zip de Drive, la app muestra lo que tiene adentro (hasta 45 MB el .zip). Se marca el documento principal (protocolo, certificado) y los demás que se quieran agregar.
- Al guardar, esos archivos se copian sueltos en la misma carpeta del .zip (si ya estaban, se reusan); el principal queda como documento del registro y los otros, más el .zip original, como "otros archivos". El .zip no se mueve ni se renombra.
- Ver un .zip ya cargado muestra la lista de su contenido para abrir cada archivo.
- Archivos de más de 15 MB: el administrador tiene el botón "Abrir en Drive".
