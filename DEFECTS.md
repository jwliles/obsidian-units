# Defect Log

## Status

No confirmed defects remain open. This file retains resolved defects and
investigated false leads to prevent regressions and repeated investigation.
Proposed capabilities remain separate in [`FUTURE_IDEAS.md`](FUTURE_IDEAS.md).

---

## Resolved D4. Retained ordinary results and embeds did not follow source edits

Changing a source note's Seed from 10 to 101 could update the seed's own
rendered paragraph while leaving both a later result and its host-note embed at
 11. The existing retained-widget refresh only tracked table cells, not ordinary
formulas.

All rendered results now retain source identities. Ordinary identities use the
declaration label or expression plus its occurrence, so preceding text edits do
not invalidate them and repeated declarations remain separate. Source editor
changes refresh matching spans across open leaves, including embeds; saved-file
changes use a fresh vault read. New embeds prefer open-editor text over saved or
cached text. Refreshes are coalesced, and version checks reject older
asynchronous reads after newer edits. Only spans belonging to that source note
are updated.

`tests/rendered-results.test.ts` reproduces source 101, dependent 102 in both
source and host, host Seed 999, and regional value 2. It also covers rapid
edits, saved/cached differences, stale-read races, unsaved source lookup, offset
shifts, error recovery, and repeated declarations.
`tests/embed-rendering.test.ts` verifies refresh using identities attached by
the actual Markdown postprocessor.

---

## Resolved D3. Embedded formulas remained source text in the host note

A host postprocessor could encounter formulas inside descendant embeds and match
those formulas against the host's evaluation index. An embed populated after the
initial pass could also miss processing entirely.

Embedded subtrees now render separately against their own complete source note
and selected heading/block range. Parent passes exclude embedded code and table
cells. A renderer-owned observer processes late-mounted content and source
attributes, coalesces work, and disconnects on unload. Nested relative links use
the containing source note; same-note embeds resolve an empty link path locally.
Unresolved embeds never fall back to host variables, and source eligibility is
preserved.

The detached-section fallback accepts only a standalone embed link. A host
section containing both declarations and an embed must retain the host source;
otherwise its own `Seed = ` declaration can remain unrendered. Regression tests
include that whole-host section shape and verify host 999 alongside embedded 11.

Regression coverage in `tests/embed-rendering.test.ts` exercises identical host
and embedded expressions, whole-note/heading/block embeds, nested relative and
same-note links, embedded table-local formulas, delayed insertion, eligibility,
unresolved sources, and observer cleanup.

---

## Resolved D2. Live Preview retained stale table results after input edits

Obsidian can retain its rendered table widget while an input cell changes.
Rebuilding ordinary CodeMirror inline decorations did not refresh result spans
inside that widget: a formula could continue to show 25 after its inputs changed
to 5 and 6, while Reading View correctly showed 30.

Rendered table results now retain their qualified cell reference and source-note
path. The Live Preview extension refreshes those spans from the current editor
source after document updates and after asynchronous table rendering. Refreshes
are coalesced per animation frame; observers and pending frames are released
when the editor extension is destroyed. Embedded notes retain their own context.
Errors and recovery update the same retained spans as successful results.

Regression coverage is in `tests/tables-live-preview.test.ts` and
`tests/tables-rendering.test.ts`.

---

## Resolved D1. Scientific notation failed before trailing arithmetic

**Resolution:** complete numeric literals are masked before unresolved-variable
detection, so exponent markers reach the arithmetic parser as part of their
numbers. Bare names such as `e3` remain unknown variables.

Regression coverage in `tests/09-scientific-notation.md` and
`tests/calculations.test.ts` spans integer and decimal mantissas, unsigned,
positive, and negative exponents, standalone values, trailing arithmetic,
uppercase `E`, and the bare-identifier boundary.

**Historical severity:** correctness-adjacent, but failed loudly rather than
producing a silent wrong number.

**Observed.**

| Expression | Result |
|---|---|
| `=1.5e3` | 1500.0 — correct |
| `=1.5^3 + 500` | 503.375 — correct |
| `=1.5e3 + 500` | **error: Unknown variable "e3"** |
| `=2e3` | 2000 — correct |

A scientific-notation literal evaluates correctly on its own. The identical
literal, followed by any further arithmetic, fails with the exact error
signature scientific notation used to produce before it was apparently fixed for
the standalone case: the tokenizer treats `e3` as a bare identifier rather than
part of the numeric literal.

The historical workaround was to expand scientific notation as multiplication by
a power of ten:

```text
1.5e3 + 500  ->  1.5*10^3 + 500
2e-3 * 4     ->  2*10^-3 * 4
```

Do not replace `1.5e3` with `1.5^3`; those expressions mean 1500 and 3.375,
respectively.

---

## Investigated, not defects — recorded to prevent re-investigation

**`=2e-3` rendering `0`.** Initially traced to the decimal-precision setting,
but presenting a non-zero result as zero is unsafe. Resolved in 0.6.0: the
configured precision remains the normal cap, but rendering extends just far
enough to expose the first significant digit whenever rounding would otherwise
show only zeros. Values whose first significant digit lies beyond ten decimal
places now use compact scientific notation; this also applies to conversions.

**`=2*e-3` and `=e` reporting "Unknown variable e."** Correct behavior. `e` has
no special meaning outside the `<digits>e<digits>` adjacency; used as a bare
identifier, it is unresolved like any other undeclared label.

**`=2**3` reporting "Malformed arithmetic expression."** Not a correctness
defect — `**` was never specified as an exponent operator; only `^` is. This is
a coverage gap (a spelling common in other languages isn't recognized), not a
wrong-answer defect, and it fails the safe way, with a visible diagnostic. Worth
a low-priority ergonomics item — accept `**` as a synonym for `^` at the
tokenizer level — but not urgent, since `^` already covers the same ground
correctly.
