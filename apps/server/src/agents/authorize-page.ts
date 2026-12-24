import { html } from "hono/html";

const bogotaTime = new Intl.DateTimeFormat("es-CO", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

/**
 * The authorization page's headers: never cached or framed, and its URL, which
 * carries the login's secret, never sent on as a referrer.
 */
export const PAGE_HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "content-security-policy": "frame-ancestors 'none'",
};

/** Seconds between the waiting page's checks for the Administrator's approval. */
const REFRESH_SECONDS = 3;

function page(title: string, body: ReturnType<typeof html>, refresh = false) {
  return html`<!doctype html>
    <html lang="es">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        ${
          refresh
            ? html`<meta http-equiv="refresh" content="${REFRESH_SECONDS}" />`
            : ""
        }
        <title>${title}</title>
        <style>
          body {
            margin: 0;
            font-family: system-ui, sans-serif;
            color: #1d1426;
            background: #f2f1f5;
          }
          main {
            max-width: 28rem;
            margin: 12vh auto;
            padding: 0 1.25rem;
            line-height: 1.5;
          }
          h1 {
            font-size: 1.375rem;
          }
          .code {
            margin: 1.5rem 0;
            padding: 1.25rem;
            border-radius: 0.875rem;
            background: #fff;
            box-shadow: 0 0 0 1px #dcd8e3;
            font:
              700 2rem ui-monospace,
              monospace;
            letter-spacing: 0.12em;
            text-align: center;
          }
          .quiet {
            color: #5d5468;
            font-size: 0.875rem;
          }
        </style>
      </head>
      <body>
        <main>${body}</main>
      </body>
    </html>`;
}

/** The code the Administrator types on her Device; the page refreshes until she approves it. */
export function waitingPage(waiting: {
  code: string;
  clientName: string;
  expiresAt: Date;
}) {
  const title = `Conectar ${waiting.clientName} a Velkra`;
  return page(
    title,
    html`<h1>${title}</h1>
      <p>
        En tu teléfono, abre <strong>Teléfonos → Conectar agente</strong>,
        escribe este código y confírmalo con tu PIN:
      </p>
      <p class="code" aria-label="Código del agente">${waiting.code}</p>
      <p class="quiet">
        Vence a las ${bogotaTime.format(waiting.expiresAt)} y sirve una sola
        vez. Esta página continúa sola cuando lo apruebes.
      </p>`,
    true,
  );
}

/** An expired or used code: the agent must start its login again. */
export function endedPage() {
  const title = "Este código ya no sirve";
  return page(
    title,
    html`<h1>${title}</h1>
      <p>Venció o ya se usó.</p>
      <p>
        Vuelve a iniciar sesión desde el agente para obtener un código nuevo.
      </p>`,
  );
}

/** An authorization request the provider refused, with nowhere safe to redirect it. */
export function refusedPage(description: string) {
  const title = "No se pudo conectar el agente";
  return page(
    title,
    html`<h1>${title}</h1>
      <p>${description}</p>
      <p>Vuelve a iniciar sesión desde el agente.</p>`,
  );
}
