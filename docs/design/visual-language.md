# Visual language: the price tag

How Velkra looks and why. The tokens live in [globals.css](../../packages/ui/src/styles/globals.css); this file holds the rules that code cannot state.

![Home, catalog, and payment before and after](./visual-language.png)

## Idea

Velkra runs in a store of appliances and furniture, where every piece on the floor carries a price tag. The tag is the brand: the logo is a V cut as a hanging tag, and a price the Customer pays wears the same yellow on screen.

## Rules

- **Yellow (`tag`) means one thing:** a price the Customer pays. Today that is a Product's Reference Price (`PriceTag`) and `Total a cobrar`. Never use it for warnings, highlights, or decoration.
- **Plum (`brand`) means action or selection.** One filled plum button leads each view.
- **Status keeps its own colors:** `ok`, `warn`, `bad`, and `outflow` for money that leaves. Plum and yellow never stand for a status.
- **Money that matters uses `font-price`,** Archivo's condensed heavy cut. Amounts inside sentences and tables stay in the text cut. All digits are tabular.
- **Anything typed or picked in uses `field`:** the input itself, or the box around an input and its unit. It carries the edge, the focus ring, and the select's arrow.
- **Radii:** `rounded-lg` inside a card, `rounded-xl` for cards and buttons, `rounded-2xl` for the largest panels, `rounded-full` for chips.
- **Home has two groups:** `Mostrador`, what happens with a Customer or the Register in front, and `Administración`, for the Administrator only.

## Why these choices

| Choice                                                         | Reason                                                                                                                                                                                                                      |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Field edges at 3.2:1 or more                                   | WCAG 2.2 [1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) asks 3:1 of the edge that identifies an input. The previous sunk field had 1.05:1 against the page.                                   |
| Every text token at 4.5:1 or more on the grounds it is used on | WCAG AA. The previous `faint` had 2.5:1 on white.                                                                                                                                                                           |
| Archivo, self-hosted                                           | One family with a width axis covers text and tag numerals. The latin subset (90 kB) is precached, so it works offline.                                                                                                      |
| Home grouped instead of 17 equal tiles                         | Frequent work comes first and the rest stays findable. Shopify gives the same reason for [enlarging its POS home grid](https://www.shopify.com/blog/shopify-pos-design-update): it is where staff spend most of their time. |
| Light theme only                                               | The app had no dark theme before, and this proposal does not add one.                                                                                                                                                       |
