# Supermarket price comparison

On a shopping list, **«Πού βγαίνει φθηνότερα;»** opens a comparison: the total of the list at every supermarket chain, cheapest first, and the saving against the most expensive. Each item is priced as:

- **Ίδιο προϊόν (same product):** the chain sells the very product. This is the product linked by barcode (when the item came from a scan), otherwise the best name match, preferring a product sold by more chains so the comparison is like-for-like.
- **Παρόμοιο (substitute):** the chain doesn't sell that product, so the most similar one it does sell is used. It must still match what was written, be in the same aisle, and have a similar name and size. It is always labelled.
- **Δεν το έχει (missing):** nothing suitable at that chain. Its total adds the **median price at the other chains**, shown as an estimate, so chains compare fairly. A chain missing more than half of the items is listed last and is never called the cheapest.

Items found at no chain are listed under «Δεν βρέθηκαν στις τιμές». They are never priced.

The screen states the source and date of the prices, and that offers and loyalty-card prices are not included.

## Where the prices come from

The app doesn't collect prices itself. The administrator loads a price file:

- **Preferred source:** Data for Greece's weekly "Supermarket Prices" dataset, built from PosoKanei.gov.gr (the Ministry's observatory, which replaced e-Katanalotis) plus the chains' online shops. It is shared on request: the owner e-mailed info@dataforgreece.com on 31/12/2026 to ask for access and terms of use.
- PosoKanei.gov.gr itself refuses automated access, so it is **not** read directly.
- Any other CSV in the same shape works. Use only data you are allowed to use, and name its source in the "Source" field: users see it.

## Loading prices

### From the admin panel (simplest)
Admin → **Τιμές σούπερ μάρκετ** → set the source → **Επιλογή αρχείου και ανέβασμα**. It works in a browser. The result shows the columns recognised, the counts, and the rows that were skipped and why. Each upload is recorded in the audit log.

### From a terminal
```
npm run prices:import -w @freshhome/api -- --file=prices.csv --source=dataforgreece --attribution="Data for Greece (PosoKanei)"
```
Inside the Railway container (`railway ssh`), drop `-w @freshhome/api`.

## File format

CSV, one row per product per chain. The separator is `,` or `;` (detected automatically). Prices can be written `1,59`, `1.59` or `1.59 €`. Column names are recognised in Greek or English, ignoring accents and case:

| Meaning | Recognised names | Required |
|---|---|---|
| Product | product, product name, name, title, description, προϊόν, ονομασία, περιγραφή | yes |
| Chain | chain, merchant, store, retailer, supermarket, αλυσίδα, κατάστημα | yes |
| Price | price, final price, τιμή, τελική τιμή | yes |
| Barcode | barcode, ean, gtin | no (makes matching exact) |
| Brand | brand, μάρκα | no |
| Category | category, κατηγορία | no (helps matching) |
| Size | size, quantity, ποσότητα, συσκευασία | no (else read from the name, e.g. «1λτ», «500γρ», «6x330ml») |
| Date | date, ημερομηνία (`2026-12-28` or `28/12/2026`) | no (else the upload day) |
| Product id | product_id, id, sku, κωδικός | no |

Rules:
- Rows without a product, chain or valid price are skipped and reported.
- The newest price per product and chain wins.
- An older file never overwrites a newer price.
- Re-uploading the same file changes nothing.
- Well-known chains get stable codes (Σκλαβενίτης, ΑΒ, Lidl, Μασούτης, My Market, Γαλαξίας, Κρητικός, Bazaar, Market In, Εγνατία, ΣΥΝ.ΚΑ, Θανόπουλος). Any other chain is created from its name.

## How matching works (for maintainers)

- `packages/shared/src/prices.ts` (pure, unit-tested):
  - Greek-aware word matching: no accents, singular and plural (ΝΤΟΜΑΤΑ/ΝΤΟΜΑΤΕΣ), short forms (ΓΑΛΑ/ΓΑΛΑΚΤΟΣ);
  - size parsing;
  - `queryScore`: every word written should be in the product; a product that starts with the first word is preferred; same aisle +, different aisle −;
  - `similarity` for substitutes;
  - `compareList` for totals, the ranking and the estimates.
- `apps/api/src/prices/`:
  - the CSV reader and import (`PriceImportService`);
  - `PricesService`, which loads candidate products by word stem and calls `compareList`;
  - `GET /lists/:listId/price-comparison` (household readers only).
- Tables: `PriceChain`, `PriceProduct`, `PriceQuote` (the newest price per product and chain), `PriceImport`.
- `apps/api/test/fixtures/prices-sample.csv` has **invented prices**, for tests and local demos only. Never upload it to staging or production.

## Known limits
- Shelf prices only: no offers, loyalty cards or per-store differences.
- Generic names ("Γάλα") are compared using one representative product. Linking an item to a scanned barcode makes it exact.
- A product priced per kilo with no package size is counted as one package, and the line is marked approximate.
