# Table calculations

The user guide is [Table calculations](MANUAL.md#table-calculations); precise
rules are in [Table-region evaluation](SEMANTICS.md#table-region-evaluation).
This document records the implemented model and deferred ideas.

## Core invariant

**Table calculations are locally aggregated but globally addressable.**

Cells participate in table-local membership indexes and coordinate resolution.
They never automatically create ordinary declaration records or join document
global histories, local accumulations, regional aggregates, or implicit label
histories. Reading a cell globally does not imply aggregate membership.

A later ordinary declaration can explicitly export any cell value. The new record
receives only its own implicit label history and explicitly attached sigils. It
does not inherit or modify the source cell's memberships. This deliberately
replaces the feature branch's earlier automatic-publication behavior.

## Regions, coordinates, and formulas

- `table:name` opens a named table; `table=name` is equivalent. `table` generates
  an unused `tableN` name. `top=table` aliases `table:table`. `bottom` closes
  either kind of region. Neither kind nests or overlaps another region.
- Each region contains one rectangular Markdown table. The top-left displayed
  cell is R1C1, including the header row. The delimiter row is not counted.
  Meaningful labels are unnecessary; empty headers are supported.
- Numeric coordinates identify cells internally and in formulas. Inside a table,
  `R2C4` selects its cell; outside tables, it selects that position in the latest
  completed table. `purchasesR2C4` selects the table named `purchases` explicitly.
  Captured values stay unchanged. Missing or failed current cells never fall
  back to an older table. References are absolute and case-insensitive.
- Whole-cell inline formulas allow forward coordinate references within the same
  table. Bare marked formulas are also supported. Ordinary variables and earlier
  table values are available from the incoming cascade. Later ordinary
  declarations and later tables are not.
- Scalar arithmetic can explicitly select noncontiguous cells, for example
  `R2C1 + R5C3 + R8C2`. Long source formulas are acceptable. Reading View needs
  no provenance badges; Live Preview and Source Mode expose formulas.
- Sigils such as `25:ex` or `` `=R3C1 * 2:ex` `` assign table-local memberships.
  Labeled formulas such as `` Fee:ex = `=R3C1 * 2` `` provide local label histories,
  not ordinary variables. Outside the table, use coordinate references.

## Table-local functions

The `t` suffix selects table-local memberships using the existing colon grammar:

| Ordinary | Table-local |
| --- | --- |
| `sum:ex` | `sumt:ex` |
| `avg:ex` | `avgt:ex` |
| `count:ex` | `countt:ex` |
| `min:ex` | `mint:ex` |
| `max:ex` | `maxt:ex` |
| `median:ex` | `mediant:ex` |
| `list:ex` | `listt:ex` |

Table functions operate only inside their current table. Equal sigils in different
tables remain independent. They share ordinary precision, filtering, contributor
ordering, type restrictions, and empty-selection rules. Filters use the same OR,
AND, and exclusion clauses, for example `sumt:ex{food}{!estimate}`. There are no
table-local `@`, `:>`, or result-collection `[]` forms.

Memberships are indexed before evaluation, so a total can appear before its
members. Selected cells become dependencies after filtering. Failed selected
cells fail the aggregate instead of silently disappearing. An aggregate result
can itself carry memberships; selecting itself is a cycle, including indirect
cycles through other formulas. A filter can explicitly exclude the result cell.
There is no automatic exclusion of aggregate-containing table members.

## Ordinary cascade boundary

Ordinary aggregates inside tables read incoming document memberships. Successful
ordinary `@` reads retain closure behavior for the incoming local accumulation;
table-local functions never read or close document accumulations. Table completion
exports coordinate lookups, not ordinary records, and does not create or replace
an ordinary regional record. `sum:>` continues to select the latest ordinary
region, or errors if none exists.

With an incoming ordinary `ex` total of 7 and sibling values `25:ex` and `40:ex`:

- `sumt:ex` inside the table returns 65, regardless of cell order.
- `sum:ex` inside and after the table remains 7.
- An ordinary `Expenses:ex` declaration reading the total contributes one record,
  making `sum:ex` return 72.

Fixtures [18](tests/18-cell-membership-and-history.md) and
[21](tests/21-table-aggregate-snapshot.md) establish isolation, independent table
memberships, preserved ordinary regions, and explicit export without membership
transfer.

## Errors and bounded work

The parser preserves source offsets, handles optional outer pipes, alignment
markers, escaped pipes, and code spans, and rejects ambiguous row widths. Regions
cannot contain unrelated prose, fences, comments, or external formula definitions.
Existing arithmetic, decimal, conversion, diagnostic, and rendering code is shared.

Circular dependencies are detected on the active path. At most 32 successive
coordinate or aggregate-member links are allowed, including paths through cached
results. Broad selections do not consume that chain allowance. Arithmetic parser
nesting is separately bounded to 64. Failures yield no partial numeric results.

Literal text and empty cells are addressable without automatic memberships.
Labeled or sigilled text-valued formulas can participate in `listt`; numeric
reducers reject text and unit-bearing values under existing rules. Empty cells
are text rather than implicit zero. Unknown groups, missing references, malformed
tables, failed dependencies, and circular references produce diagnostics.

References always mean their written coordinates. Valid numbers cannot reveal
unintended edits, so there is no movement history, automatic formula rewriting,
or stale-reference detection. A future move-aware feature must update visible
reference text when following moved contents.

## Deferred work

- Range, row, column, and arbitrary cell-collection shorthand.
- Named row or column references, requiring a distinct reference kind and current
  name lookup; whether implicit movement of named targets is desirable remains open.
- Org-style external formulas that write into destination cells or reusable column
  placeholders. Existing external formulas read cells and render their own result.
- A SolidWorks-inspired dependency/formula inspector in a sidebar or dialog, with
  outgoing arrows to dependencies and incoming arrows from dependents.
- Incremental and persistent result caches. Reuse unchanged results and invalidate
  affected dependencies using source/edit information where useful; design this
  after measuring performance, without duplicating the full note unnecessarily.

## Validation

`tests/tables.test.ts` covers parsing, coordinates, bounded dependencies, types,
markers, and cascade boundaries. `tests/table-aggregates.test.ts` covers all seven
`t` functions, filters, composite expressions, independent scopes, failed members,
cycles, filtered self-exclusion, depth limits, and explicit export.
`tests/tables-rendering.test.ts` covers result/error replacement and Markdown
preservation. `tests/tables-live-preview.test.ts` covers retained widgets, repeated
edits, error recovery, source-offset changes, and embedded-note isolation.

`npm test` runs all unit and Markdown fixtures; `npm run build` type-checks and
bundles the plugin. No optimization or inspector is required for basic tables.
