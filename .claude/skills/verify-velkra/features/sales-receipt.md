# Sales Receipt

Every confirmed Sale has a non-fiscal Sales Receipt numbered with its Device's Receipt Prefix and that Device's own sequence, as in `A-000001`, with no gaps and no collisions across Devices. Installment Receipts (see [Layaways](./layaways.md)) draw from the same sequence. Step 3 of a Sale (`Paso 3 de 3 · Recibo`) shows the receipt as it prints at 58 mm, `Imprimir` opens the browser's print dialog (Android's system print service on a phone) with the receipt alone on paper 58 mm wide and as long as the receipt, and `PDF` shares it as a PDF through the phone's share sheet, or downloads it where the browser cannot share files. Any User may note an optional, manually typed Fiscal Document Reference on the Sale, which the receipt then shows. Everything works offline.

## Sub-features

- `receipt-number` the confirmation reads `Recibo <prefix>-<six digits> · <methods>`; the Device's first Sale is `-000001`, its next `-000002`, whatever else it records between them except an Installment, whose Installment Receipt takes the next number of the same sequence. The receipt region is named `Recibo de venta <number>`.
- `receipt-non-fiscal` the receipt reads `VELKRA`, `Comprobante interno`, and `No es factura de venta ni documento equivalente DIAN`, then `Recibo de venta <number>`, the Bogota date (`15/12/2026`) and time, each line's name with `<qty> x $ <unit price>` and its amount, then `Serial <serial>` for each serialized unit, `* Pendiente de entrega` under a line delivered later, `TOTAL`, each payment method with its amount (for a Sale converted from a Layaway, `Abonos del separado $ <total>` instead, as its Installments paid it; a Product Change's Sale adds `Producto cambiado $ <credit>`, what the replaced line paid), `Descuentos $ <n>` when a line was below its Reference Price, and `Gracias por su compra`. It never says `factura` without the disclaimer.
- `receipt-print` `Imprimir` opens the print dialog; in print media only the receipt shows, on a page 58 mm wide.
- `receipt-pdf` `PDF` shares or downloads `Recibo <number>.pdf`: one page 58 mm wide with the same rows in Courier. A download reads `PDF descargado · Recibo <number>`.
- `fiscal-reference` the form `Documento fiscal` has `Documento fiscal (opcional)` and `Anotar`. Blank, it reads `Escribe el número del documento fiscal.`; noted, `Anotado en el recibo: <reference>`, and the receipt shows `Documento fiscal: <reference>`. Noting another replaces it. The Administrator's `Actividad` lists it as `Documento fiscal anotado`.

## How to get to it (user POV)

- Confirm a Sale as in [Record a Sale](./record-sale.md): step 3 shows the receipt.
- Convert a Layaway paid in full as in [Layaways](./layaways.md): its Sale's screen shows the receipt.

## Driving it with playwright-cli

Preconditions: the baseline from [README.md](./README.md), enrolled with prefix `A`, and `Licuadora Oster` with Reference Price `200000` as in [Create and duplicate a Product](./record-product.md). For the offline proof, go offline as in [Offline app](./offline-app.md) first.

- **Sell.** Record a Sale of the Licuadora at `180000` in cash as in [Record a Sale](./record-sale.md): the status reads `Venta registrada · $ 180.000` and `Recibo A-000001 · Efectivo`.
- **Read.** `snapshot` the region `Recibo de venta A-000001`: the disclaimer, the line `1 x $ 180.000`, `TOTAL`, `Efectivo`, and `Descuentos $ 20.000`.
- **Print.** Click `getByRole('button', { name: 'Imprimir' })` (headless Chromium returns from the dialog at once). Prove the print layout with `run-code "async page => { await page.pdf({ path: '<evidence>/print.pdf', preferCSSPageSize: true }) }"` and read the PDF: one page, 58 mm wide (about 164 pt), holding only the receipt. `set-media print` and a screenshot show the same.
- **PDF.** `run-code "async page => { const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('region', { name: /Recibo de venta/ }).getByRole('button', { name: 'PDF' }).click()]); await d.saveAs('<evidence>/' + d.suggestedFilename()); return d.suggestedFilename(); }"`: `Recibo A-000001.pdf`; read it: the same rows, 58 mm wide.
- **Fiscal reference.** Click `Anotar` blank: the alert. Fill `getByLabel('Documento fiscal (opcional)')` with `FE-1043` and click `Anotar`: `Anotado en el recibo: FE-1043` and the receipt shows `Documento fiscal: FE-1043`.
- **Sequence.** Record an Expense, then click `Nueva venta` and sell again: `Recibo A-000002`.
- **Persist.** `reload` (offline when proving offline), unlock as Marta: `Actividad` lists `Documento fiscal anotado` and two `Venta registrada`.

## Gotchas

- There is no list of Sales yet: a receipt is reachable only on step 3 right after confirming, so prove its number and Fiscal Document Reference there and through `Actividad`.
- Headless Chromium has no file share sheet, so `PDF` downloads; on Android it opens the share sheet instead. Printing on the Store's real printer is a go-live check, not this run's.
- A receipt shows `?-000001` only for another Device whose prefix this one never learned; this Device always knows its own.
- `apps/web/e2e/sale.e2e.ts` drives `receipt-number`, `receipt-non-fiscal`, `receipt-pdf`, and `fiscal-reference` offline on every CI build. `packages/db/test/sales.test.ts` and `sync.test.ts` prove numbering without gaps and without collisions across Devices.
