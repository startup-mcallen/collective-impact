# Collective Impact · instrucciones para Claude

CRM/dashboard de Amy De la Hoz y Jorge Sánchez (McAllen Chamber of Commerce) para dar seguimiento a los emprendedores que ayudan. Vive en **https://soloamy.com/collectiveimpact**.

## Cómo funciona

- **Datos:** el Google Sheet privado "Collective Impact CRM" (pestañas `Untitled` = emprendedores y `Programas`). Agregar o editar emprendedores se hace en el Sheet, **no** en este repo.
- **Servidor:** `src/worker.js` es un Cloudflare Worker. Lee el Sheet con la API de Google Sheets (cuenta de servicio de solo lectura) y sirve el dashboard.
- **Acceso:** Cloudflare Access protege la ruta. Solo entran los correos autorizados con un código por correo, y el Worker verifica la firma del token de Access (`Cf-Access-Jwt-Assertion`) antes de dar datos.
- **Página:** `public/collectiveimpact/` (`index.html`, `styles.css`, `app.js`). JavaScript sin frameworks ni build.
- **Publicación:** cada push a `main` se publica solo con Cloudflare Workers Builds (`npx wrangler deploy`) en menos de un minuto. Lo que llega a `main` queda en vivo.

## Reglas

1. **Nunca guardes secretos en el repo.** El repo es público. Las llaves (`GOOGLE_SA_KEY`, `SHEET_EDIT_URL`) viven solo como secretos en Cloudflare (Workers → collective-impact → Settings → Variables and secrets). Nada de datos reales de clientes en el código; `demo.json` solo lleva datos ficticios.
2. **Corre `npm test` antes de cada push** y no subas nada si alguna prueba falla. Si cambias el Worker, agrega o ajusta pruebas en `tests/worker.test.js`.
3. **Todo va bilingüe EN | ES.** Cada texto nuevo de la interfaz va en los dos idiomas dentro del objeto `T` de `app.js` (y `VAL_EN` para valores del Sheet).
4. **Respeta la marca:** Startup McAllen Palm Purple `#5B14D6`, blanco, lavanda `#A98BFA`, fuente Manrope. No cambies los colores.
5. **Seguridad de la página:** la CSP no permite scripts ni estilos en línea. Nada de `<script>` dentro del HTML ni atributos `style=` u `onclick=`; usa `styles.css` y `app.js`. Todo texto que venga del Sheet pasa por `esc()` antes de entrar a `innerHTML`.
6. **Columnas del Sheet:** si agregas una columna, mapéala en `FIELDS` dentro de `src/worker.js` (los encabezados se normalizan sin acentos ni espacios).
7. **No cambies el acceso** (rutas en `wrangler.toml`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, la verificación de Access) sin hablarlo con Amy.
8. Commits pequeños con mensajes claros en español.

## Probar

```bash
npm install
npm test                                  # pruebas del Worker
open public/collectiveimpact/index.html?demo   # diseño con datos de ejemplo
```

También se puede ver en vivo con datos de ejemplo en `https://soloamy.com/collectiveimpact/?demo` (requiere haber entrado con Access).
