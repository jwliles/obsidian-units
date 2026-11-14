---
title: 20-failed-reference-isolation
aliases:
  - 20 failed reference isolation
---

# 20-failed-reference-isolation

## Missing cell within a valid table

`=table:missing` <!-- expect:structure region-table -->

| Label | Value |
| ----- | ----- |
| Good  | 8     |
| Bad   | `=R99C2 + 1` |
| More  | `=R2C2 + 2` |

`=bottom` <!-- expect:structure region-bottom -->

Good survives = `=missingR2C2` <!-- expect:value 8 -->
More survives = `=missingR4C2` <!-- expect:value 10 -->
Bad fails = `=missingR3C2` <!-- expect:error unbound-variable -->

## Self-cycle and independent cell

`=table:selfcycle` <!-- expect:structure region-table -->

| Label | Value |
| ----- | ----- |
| Loop  | `=R2C2 + 1` |
| Good  | 11 |

`=bottom` <!-- expect:structure region-bottom -->

Cycle fails = `=selfcycleR2C2` <!-- expect:error unbound-variable -->
Independent = `=selfcycleR3C2` <!-- expect:value 11 -->
