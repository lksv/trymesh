// Tables of data the engine carries (hardware, materials, threads). The rule is decided in D36:
// a catalog fills fields, the document stores the numbers.
// - Every catalog has its own columns; a kind of part with other columns is another catalog.
// - Code reads `DATA_CATALOGS` directly and gets the row type of the catalog it names; a column
//   that does not exist does not compile, and a column of numbers has a unit.
// - An untyped caller (MCP) uses the query `catalog`, which answers with the table without its row
//   type. The description for the AI lists the catalogs by name and summary only, so it does not
//   grow with the tables.
// A package adds a catalog as a module with its row type in `catalogs/` (the hardware of D46 in
// `catalogs/hardware.ts`), one line in the map `Catalogs` (by declaration merging) and one entry of
// `DATA_CATALOGS`.
import type { Unit } from './catalog';
import { clearanceHoles, countersunkScrews, heatSetInserts, hexNuts, socketHeadScrews } from './catalogs/hardware';
import { MATERIALS } from './catalogs/materials';
import { metricThreads } from './catalogs/threads';
import { deepFreeze, has } from './util';

// Read-only: `DATA_CATALOGS` is frozen (X51), so a write does not compile.
export interface DataCatalog<Row extends { [K in keyof Row]: number | string }> {
  readonly title: string;
  readonly summary: string;
  readonly source: string; // the standard or the data sheet the rows come from; "typical values" when there is none
  readonly columns: { readonly [K in keyof Row]: { readonly title: string; readonly unit: Row[K] extends number ? Unit : 'text' } };
  readonly rows: { readonly [key: string]: Readonly<Row> }; // by key, such as "M3"
}

// A catalog without its row type: what the query `catalog` answers with.
// Read-only too: the query `catalog` answers frozen, like every query.
export interface CatalogTable {
  readonly title: string;
  readonly summary: string;
  readonly source: string;
  readonly columns: { readonly [column: string]: { readonly title: string; readonly unit: Unit | 'text' } };
  readonly rows: { readonly [key: string]: { readonly [column: string]: number | string } };
}

// The row type of every catalog by name.
export interface Catalogs {}
export type CatalogSet = { readonly [N in keyof Catalogs]: Catalogs[N] extends { [K in keyof Catalogs[N]]: number | string } ? DataCatalog<Catalogs[N]> : never };

// Frozen: every engine of the process and every caller reads the same tables (X51).
export const DATA_CATALOGS: CatalogSet = deepFreeze({ clearanceHoles, socketHeadScrews, countersunkScrews, hexNuts, heatSetInserts, materials: MATERIALS, metricThreads });

// The table of the catalog `name`, with all its rows or with the one row `key`. A row type written
// as an interface is not a dictionary to the compiler, so a catalog is taken with its columns and
// rows as objects and the columns and rows are copied: the caller owns the table (X51). Returns
// what is missing instead of a table: the name or the key.
export function catalogTable(catalogs: { readonly [name: string]: { title: string; summary: string; source: string; columns: object; rows: object } }, name: string, key?: string): CatalogTable | { missing: 'name' | 'key' } {
  if (!has(catalogs, name)) return { missing: 'name' };
  const catalog = catalogs[name] as CatalogTable;
  if (key !== undefined && !has(catalog.rows, key)) return { missing: 'key' };
  const rows = Object.fromEntries((key === undefined ? Object.keys(catalog.rows) : [key]).map((row) => [row, { ...catalog.rows[row] }]));
  return { title: catalog.title, summary: catalog.summary, source: catalog.source, columns: Object.fromEntries(Object.entries(catalog.columns).map(([column, spec]) => [column, { ...spec }])), rows };
}
