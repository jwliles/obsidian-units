# Obsidian Quantities

Obsidian Quantities is a calculation language that lives naturally inside your
notes. It began with unit conversion, grew into a practical calculator for
recipes and everyday quantities, and now supports variables and scoped
aggregation for ledger-like, Soulver-style calculations. Markdown remains
readable source: only explicitly allowed files and marked inline code or
declared tables belong to the plugin, and headings or layout never acquire
hidden calculation meaning. Explicit table regions add coordinate-based formulas
with forward cell references.

```markdown
Trip distance: `=5 mi to km`
Cost per mile = `=42.50 / 18`

CAC:ex = `=350.00`
OG&E:ex = `=200.00`
Walmart:ex:gr = `=100.00`

Total Expenses = `=sum:ex`
Groceries = `=sum:ex{gr}`
```

Files participate according to an All/No default, path and glob exceptions, file
commands, and a final `quantities` frontmatter override. Within eligible files,
the default `` `=` `` prefix is configurable.

This README is the short tour. The [manual](MANUAL.md) is the complete user
guide, [semantics](SEMANTICS.md) defines the language precisely, and the
[design record](DESIGN_RECORD.md) explains why its major rules were chosen.
[Future ideas](FUTURE_IDEAS.md) are unimplemented proposals; confirmed
implementation problems are tracked separately in [DEFECTS.md](DEFECTS.md).

## Installation

Obsidian Quantities is currently installed manually:

1. Download or build `main.js`, `manifest.json`, and `styles.css`.
2. Place them in `<vault>/.obsidian/plugins/obsidian-quantities/`.
3. Reload Obsidian and enable **Obsidian Quantities** under **Settings →
   Community plugins**.

For development, clone the repository directly into that plugin directory, run
`npm install`, then run `npm run build`.

After enabling the plugin, configure **Settings → Obsidian Quantities → File
eligibility**, run **Enable Quantities for current file**, or add
`quantities: true` frontmatter. The initial default is **No files**.

## Highlights

- Converts length, area, mass, volume, speed, acceleration, data, time,
  pressure, energy, power, and temperature.
- Converts between mass and volume using configurable material densities.
- Evaluates arithmetic with exact decimal values, variables, parentheses,
  exponents, scientific notation, and implicit multiplication.
- Evaluates ordinary declarations from top to bottom with clear unknown-variable
  and forward-reference errors.
- Calculates explicitly declared Markdown tables with R1C1 cell references,
  bounded forward dependencies, isolated sigils, and table-local aggregates.
- Aggregates successful declarations with `sum`, `count`, `avg`, `median`,
  `min`, and `max`, or displays contributors with `list`.
- Filters groups with OR, AND, and exclusion clauses.
- Closes local accumulations explicitly when an `@` aggregate reads them.
- Aggregates declarations between balanced `top` and `bottom` regional markers.
- Reports malformed expressions and unknown sigils instead of silently returning
  zero.
- Renders in both Live Preview and Reading View while revealing source at the
  cursor.
- Provides commands for plain-text conversion, result insertion, rendering
  control, and marker migration.

## Core syntax

### Conversions and arithmetic

```markdown
`=5 ft to cm`
`=30 ml of maple syrup to g`
`=(12.50 + 7.25) * 2`
```

The conversion separators `to`, `as`, `in`, and `->` are supported. Add
`| value`, `| unit`, or `| result` to control the displayed portion.

### Variables and groups

```markdown
Budget = `=1000`
CAC:ex:hosting = `=350`
Power:ex:utilities = `=200`

Remaining = `=Budget - sum:ex`
Utilities = `=sum:ex{utilities}`
```

A repeated label updates the variable to its latest successful value. Every
declaration also joins its implicit label history, while sigils add explicit
cross-cutting memberships. The declaration `CAC:ex` is therefore available to
both `sum:cac` and `sum:ex` without copying or double-counting the record.

### Local accumulation

```markdown
Rent:ex = `=800`
Power:ex = `=150`
First period = `=sum@ex`

Groceries:ex = `=200`
Fuel:ex = `=90`
Second period = `=sum@ex`
```

The first total is 950 and closes the local `ex` accumulation. The next `ex`
declaration opens a fresh one, so the second total is 290. A single-colon
`sum:ex` still returns the note-wide total, 1240. Markdown structure never opens
or closes scope.

### Regional aggregation

```markdown
`=top`
A = `=10`
B = `=20`
Running = `=sum:>`
`=bottom`

Final = `=sum:>`
```

`sum:>` reads the active region, or the latest completed region after `bottom`.
Reads do not close a region. The `top`, `bottom`, and `table` names are reserved
for regional structure. Reading View conceals these markers and declaration
sigils as calculation metadata. Source Mode always exposes them; Live Preview
reveals source at the cursor.

Name a region when its positional member set must be queried later:

```markdown
`=top:pay 1`
A = `=10`
B = `=20`
`=bottom`

Total = `=sum:>pay 1`
```

Within a summary region, `sum:>[]` sums declarations that are themselves pure
`sum` results; the same form works for the other numeric functions. Use
`list:group`, `list@group`, or `list:>` to display contributing labels.

Aggregate targets end when arithmetic begins, so compact expressions work:

```markdown
Remaining = `=Budget-sum:ex`
Projected = `=sum:ex+25`
```

## Table calculations

```markdown
`=table:costs`

| Item | Amount |
| --- | ---: |
| Total | `=sumt:ex` |
| Materials | 12.50:ex |
| Shipping | 7.25:ex |

`=bottom`

Total:ex = `=costsR2C2`
Expenses = `=sum@ex`
```

Both results are 19.75. `sumt:ex` selects only this table's memberships; cells
never automatically join ordinary histories or accumulations. The explicit
`Total:ex` declaration adds one ordinary record. The top-left displayed cell is
R1C1; the delimiter row is not counted. Tables allow forward cell references,
while the surrounding cascade stays sequential. Regions do not nest. Cell
dependencies are limited to 32 links, with explicit errors for cycles and
excessive depth. Coordinates always read their current positions; edits do not
rewrite references or produce stale-reference warnings. See the
[table guide](MANUAL.md#table-calculations) for membership, evaluation
boundaries, and supported syntax.

## Expression markers and plugin compatibility

The marker defaults to `=` and can be changed in plugin settings. If it is
changed to `~`, expressions must begin with `~`:

```markdown
`~5 ft to cm`
Total = `~sum:ex`
```

Old-marker declarations produce a helpful diagnostic. Run **Update Quantities
markers in current file** to migrate recognized declarations, aggregates, and
conversions in the active note. Ambiguous standalone arithmetic is intentionally
not rewritten.

Custom markers are a practical way to avoid an inline syntax collision, but the
setting must be synchronized across devices for notes to remain portable.

Rendered note, heading, and block embeds evaluate against the complete embedded
source note, so their calculations retain the same values they have when read
directly, including nested or asynchronously mounted embedded content. Source
edits refresh retained results in both the source note and its open embeds. Very
small non-zero arithmetic and conversion results switch to compact scientific
notation when fixed notation would require more than ten decimal places.

## Commands

- **Convert units in selection or current line** replaces plain conversion text
  with an equation-style result.
- **Insert unit conversion result only** replaces a conversion with only its
  formatted result.
- **Toggle rendered calculations in active editor** toggles calculation
  rendering in the active editor.
- **Update Quantities markers in current file** migrates recognized expressions
  from the previous marker to the active marker.
- **Enable Quantities for current file** and **Disable Quantities for current
  file** store an explicit JSON-backed decision for that note.

File and folder context menus provide the same controls; folder decisions apply
recursively.

The calculator ribbon icon also converts the current line.

## Settings

Obsidian Quantities provides settings for file eligibility, decimal precision,
the expression marker, Live Preview rendering, per-unit display style, and
material densities. See the [settings reference](MANUAL.md#settings) for exact
behavior.

Material densities are stored with the rest of the plugin settings in
`data.json`:

```json
{
  "densities": [
    { "name": "maple syrup", "value": 1.37, "unit": "g/ml" }
  ]
}
```

## Errors are visible

Unknown variables, groups, local accumulations, and regions are errors. So are
incorrect markers, invalid conversions, division by zero, malformed filters,
empty `avg`/`median`/`min`/`max`, and attempts to include unit-bearing or text
values in numeric aggregates. `list` accepts every successful declaration value
because it returns labels rather than reducing values. Failed declarations do
not enter variables or groups and do not silently contribute zero.

## Development

```bash
npm install
npm test
npm run build
```

The language is specified in [SEMANTICS.md](SEMANTICS.md). Design rationale
lives in [DESIGN_RECORD.md](DESIGN_RECORD.md); neither document is a second user
manual.
