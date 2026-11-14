---
title: 17-dependency-branching
aliases:
  - 17 dependency branching
---

# 17-dependency-branching

`=table:graph` <!-- expect:structure region-table -->

| Label | Result |
| ----- | ------ |
| Root  | `=R3C2 + R4C2 + R6C2` |
| Left  | `=R5C2 * 2` |
| Right | `=R5C2 + 3` |
| Base  | 4 |
| Extra | 10 |

`=bottom` <!-- expect:structure region-bottom -->

Root = `=graphR2C2` <!-- expect:value 25 -->
Left = `=graphR3C2` <!-- expect:value 8 -->
Right = `=graphR4C2` <!-- expect:value 7 -->
Base = `=graphR5C2` <!-- expect:value 4 -->

## Noncontiguous cells, explicitly selected

Selected = `=graphR3C2 + graphR5C2 + graphR6C2` <!-- expect:value 22 -->
Repeated = `=graphR5C2 + graphR5C2 + graphR5C2` <!-- expect:value 12 -->
