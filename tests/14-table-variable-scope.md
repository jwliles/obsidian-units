---
title: 14-table-variable-scope
aliases:
  - 14 table variable scope
---

# 14-table-variable-scope

A = `=10` <!-- expect:value 10 -->
B = `=3` <!-- expect:value 3 -->

`=table:scope` <!-- expect:structure region-table -->

| Label  | Result      |
| ------ | ----------- |
| First  | `=R4C2 + A` |
| Second | `=B * 2`    |
| Third  | `=R3C2 + 1` |

`=bottom` <!-- expect:structure region-bottom -->

First = `=scopeR2C2` <!-- expect:value 17 -->
Second = `=scopeR3C2` <!-- expect:value 6 -->
Third = `=scopeR4C2` <!-- expect:value 7 -->

A = `=100` <!-- expect:value 100 -->
Preserved = `=scopeR2C2` <!-- expect:value 17 -->

## A declaration after the table is not visible inside it

`=table:late` <!-- expect:structure region-table -->

| `=Future + 1` |
| ------------- |

`=bottom` <!-- expect:structure region-bottom -->

Future = `=9` <!-- expect:value 9 -->
Unavailable = `=lateR1C1` <!-- expect:error unbound-variable -->
