# SLC Campañas SMS

Programa para mandar campañas de SMS por Twilio (como ClickSend) para SLC Universal Auctions.

## Instalar (una sola vez) — Windows
1. Instala **Node.js** (versión LTS) desde https://nodejs.org/es/download → siguiente, siguiente, terminar.
2. Descomprime la carpeta `slc-campanas` donde quieras (por ejemplo en Documentos).
3. Doble clic en **`Iniciar SLC Campanas.bat`**.
   - La primera vez tarda 1–2 minutos instalando.
   - Se abre el navegador en http://localhost:3000 → crea tu contraseña.

## Usarlo cada día
Doble clic en **`Iniciar SLC Campanas.bat`**. **No cierres la ventana negra** mientras lo usas
(ni si tienes campañas programadas: la computadora debe estar prendida a esa hora).

## Conectar Twilio
Ajustes → pega Account SID, Auth Token y tu número de Twilio → "Guardar y probar conexión".
Hasta entonces está en **modo prueba** (no se envía nada de verdad).

## Lo que hace
- **Inicio:** enviados/recibidos (30 días), gasto del mes, gasto total, factura oficial de Twilio, gráfica por día, contabilidad por mes (descargable a Excel).
- **Contactos:** listas ilimitadas, agregar a mano o importar Excel/CSV (hasta 20,000 filas), buscar, ordenar, seleccionar, copiar/mover, borrar, descargar.
- **Bajas (STOP):** quien responde STOP/ALTO/BAJA/CANCEL… pasa solo a Bajas, se quita de todas las listas y **nunca** se vuelve a guardar ni a recibir mensajes. Solo sale si el cliente responde START.
- **Campañas:** varias listas a la vez sin repetir números, campos personalizados, plantillas, link, emojis, contador de SMS y costo, vista previa en teléfono, prueba a tu celular, enviar ahora o **programar hora**, borradores, detalle por campaña (entregados, fallidos, respuestas, bajas, costo).
- **Respuestas:** ver y contestar lo que escriben los clientes.

## Respaldo
Todo se guarda en `data\slc.db`. Cópialo a una USB o Google Drive de vez en cuando.
