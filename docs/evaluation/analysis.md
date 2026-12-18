La suite completa se ejecutó una vez con el prompt 1.2.1. Después, `order-store-closed` se volvió a correr dos veces para comprobar su estabilidad, tras corregir su aserción. Todos los resultados del reporte corresponden a la misma versión del prompt.

**Catálogo general (`catalog-overview`).** Antes de la herramienta `list_catalog`, ante "¿qué productos tienen?" el asistente preguntaba qué producto buscaba. Con `list_catalog` y su ejemplo en el prompt, lista los productos activos con su precio y unidad, sin consultar Qdrant.

**Cantidad implícita en un pedido (`order-store-closed`).** En una versión anterior del prompt, ante "Quiero comprar un taladro" el asistente preguntaba cuántos taladros quería y no avanzaba con el pedido: aplicaba al pie de la letra la regla "si falta la cantidad, pregúntala". El prompt 1.2.1 aclara que "un" o "una" cuentan como 1. Desde entonces el asistente verifica el stock, pide la confirmación y registra el pedido.

**Aserciones demasiado estrictas.** Tres expectativas rechazaban respuestas correctas y se corrigieron sin tocar el prompt:

- `faq-delivery`: el asistente respondió "Sí, hacemos entregas a domicilio.". La expresión regular usaba `\b` sin la bandera `u`, y en JavaScript `\b` no reconoce la "í" como letra.
- `greeting-with-question`: ante "buenas, ¿a qué hora abren?" el asistente dio la hora de apertura y los días de atención. La expectativa exigía también la hora de cierre, que la pregunta no pide.
- `order-store-closed`: el domingo, el asistente respondió "como la tienda está cerrada, atenderemos tu pedido mañana desde las 8:00 a. m.". La expectativa solo aceptaba "siguiente horario hábil" o "lunes".

**Limitaciones.** El modelo no es determinista: cada escenario se ejecutó una vez, salvo `order-store-closed`, y `--runs=N` mide la estabilidad. Las aserciones de contenido usan frases y expresiones regulares, que pueden rechazar respuestas correctas redactadas de otra forma. El costo no aplica descuento por caché.
