# Collective Impact CRM

Dashboard sencillo para dar seguimiento a los emprendedores que acompañamos Amy y Jorge.
Vive en **soloamy.com/collectiveimpact**, protegido con Cloudflare Access (código por correo, solo correos autorizados), y lee la información en vivo de un Google Sheet.

- Fuente: Manrope · Colores: Palm Purple `#5B14D6` y blanco (Startup McAllen Brand Guidelines)
- Se actualiza solo cada 60 segundos
- Solo entran los correos de la política "Equipo Collective Impact" en Zero Trust → Access controls → Applications → Collective Impact
- El Worker revisa la firma del token de Access antes de dar datos
- El link del Sheet vive como secreto en Cloudflare; nunca llega al navegador

## Cómo funciona

```
Navegador ──Cloudflare Access──▶ Cloudflare Worker (soloamy.com/collectiveimpact*) ──▶ Google Sheet (CSV)
```

El Worker solo responde en `/collectiveimpact*`, así que el resto del portfolio en soloamy.com no se toca.

## 1. El Google Sheet

1. Crea un Sheet con estos encabezados (están en `docs/plantilla-sheet.csv`):

   | Emprendedor | Negocio | Responsable | Etapa | Estatus | Industria | Programa | Próximo paso | Próximo seguimiento | Último contacto |
   |---|---|---|---|---|---|---|---|---|---|

   - **Responsable**: `Amy` o `Jorge` (así decide en qué columna sale)
   - **Estatus**: `Activo`, `En pausa`, `Graduado` o `Cerrado` (Graduado y Cerrado salen atenuados)
   - **Próximo seguimiento**: fecha `2027-01-08` o `1/8/2027`. Si ya pasó, sale en rojo como *Vencido*
2. Archivo → Compartir → **Publicar en la web** → la hoja → formato **CSV** → Publicar. Copia el link.

> Ojo: un Sheet publicado en CSV lo puede abrir quien tenga ese link exacto. Por eso el link solo se guarda como secreto del Worker y no aparece en el código ni en la página. No lo compartas.

### Pestaña "Programas"
Latina Hope, InnovationTX y 1MC no se cuentan por persona sino como totales. Van en la pestaña **Programas**:

| Programa | Periodo | Eventos | Emprendedores | Asistentes | Notas |
|---|---|---|---|---|---|

Una fila por evento, cohorte o mes. El dashboard suma por programa. El `gid` de cada pestaña está en `wrangler.toml` (`CLIENTS_GID`, `PROGRAMS_GID`).

Walk-ins: escribe `Walk-in` en Emprendedor y en Estatus; salen atenuados y no cuentan como activos.

## 2. Deploy en Cloudflare

Requisitos: Node 18+, la cuenta de Cloudflare donde está soloamy.com.

```bash
npm install
npx wrangler login
npx wrangler secret put SHEET_CSV_URL   # pega el link CSV del paso 1
npm run deploy
```

Listo: https://soloamy.com/collectiveimpact

### Deploy automático desde GitHub (opcional)
En Cloudflare → Workers & Pages → `collective-impact` → Settings → Builds → conecta este repo. Cada push a `main` despliega solo.

## Vista de demo

`https://soloamy.com/collectiveimpact/?demo` muestra el diseño con datos de ejemplo (sin datos reales).

## Desarrollo local

```bash
# Local: la API pide token de Access; usa ?demo para ver el diseño
echo 'SHEET_CSV_URL="https://docs.google.com/..."' >> .dev.vars
npm run dev   # http://localhost:8787/collectiveimpact/
```

## Cambiar las personas

En `wrangler.toml`, `OWNERS = "Amy,Jorge"`. Agrega un nombre y aparece una columna nueva.
