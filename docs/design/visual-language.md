# Visual language

How Velkra looks and why. The tokens live in [globals.css](../../packages/ui/src/styles/globals.css); this file holds the rules that code cannot state.

![Home, catalog, and payment before and after](./visual-language.png)

## Idea

A quiet screen with one color. The neutrals and the accent come from [Radix Colors](https://www.radix-ui.com/colors), slate and indigo, so the only things that stand out are the next action, the money, and whatever needs attention. The logo is a V cut as a showroom price tag.

## Rules

- **Indigo (`brand`) means action or selection.** One filled indigo button leads each view. Icons that only illustrate a label stay `ink`.
- **`brand-soft` holds `Total a cobrar`,** the one amount the Customer is asked for.
- **Status keeps its own colors:** `ok`, `warn`, `bad`, and `outflow` for money that leaves. Indigo never stands for a status.
- **Money that matters uses `font-price`,** Archivo's condensed heavy cut, in `ink`. Weight makes a price easy to find, not color. Amounts inside sentences and tables stay in the text cut. All digits are tabular.
- **Anything typed or picked in uses `field`:** the input itself, or the box around an input and its unit. It carries the edge, the focus ring, and the select's arrow.
- **Radii:** `rounded-lg` inside a card, `rounded-xl` for cards and buttons, `rounded-2xl` for the largest panels, `rounded-full` for chips.
- **Home has two groups:** `Mostrador`, what happens with a Customer or the Register in front, and `Administración`, for the Administrator only.

## Why these choices

| Choice                                                         | Reason                                                                                                                                                                                                                      |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Radix Colors                                                   | A maintained palette whose steps are made to work together. Indigo is the accent because it sits far from the green, amber, orange, and red that already mean something here.                                               |
| Field edges at 3.6:1 or more                                   | WCAG 2.2 [1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) asks 3:1 of the edge that identifies an input. The previous sunk field had 1.05:1 against the page.                                   |
| Every text token at 4.5:1 or more on the grounds it is used on | WCAG AA. Radix's own green, amber, and orange text steps miss it on their soft grounds, so those three are darker here.                                                                                                     |
| Archivo, self-hosted                                           | One family with a width axis covers text and price numerals. The latin subset (90 kB) is precached, so it works offline.                                                                                                    |
| Home grouped instead of 17 equal tiles                         | Frequent work comes first and the rest stays findable. Shopify gives the same reason for [enlarging its POS home grid](https://www.shopify.com/blog/shopify-pos-design-update): it is where staff spend most of their time. |
| Light theme only                                               | The app had no dark theme before, and this proposal does not add one.                                                                                                                                                       |
