---
title: 16-named-table-cross-references
aliases:
  - 16 named table cross references
---

# 16-named-table-cross-references

## Source table

`=table:parts` <!-- expect:structure region-table -->

| Part | Cost |
| ---- | ---- |
| A    | 8.25 |
| B    | 4.75 |

`=bottom` <!-- expect:structure region-bottom -->

Subtotal = `=partsR2C2 + partsR3C2` <!-- expect:value 13.00 -->

## Later table using earlier values

`=table:invoice` <!-- expect:structure region-table -->

| Label | Value |
| ----- | ----- |
| Base  | `=Subtotal` |
| Fee   | 2.00 |
| Total | `=R2C2 + R3C2` |

`=bottom` <!-- expect:structure region-bottom -->

Invoice total = `=invoiceR4C2` <!-- expect:value 15.00 -->
Parts still accessible = `=partsR3C2` <!-- expect:value 4.75 -->
