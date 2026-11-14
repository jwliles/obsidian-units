---
title: 19-table-coordinate-structure
aliases:
  - 19 table coordinate structure
---

# 19-table-coordinate-structure

## The header counts; the delimiter row does not

`=table:coordinates` <!-- expect:structure region-table -->

| First | Second | Third |
| :---- | :----: | ----: |
| 2     | 3      | `=R2C1 * R2C2` |
| 5     | 7      | `=R3C1 + R3C2` |

`=bottom` <!-- expect:structure region-bottom -->

Product = `=coordinatesR2C3` <!-- expect:value 6 -->
Sum = `=coordinatesR3C3` <!-- expect:value 12 -->
Header is not a numeric value = `=coordinatesR1C1 + 1` <!-- expect:error text-arithmetic -->

## An ordinary table is not a Quantities table region

| Item | Value |
| ---- | ----- |
| A    | 99    |

Still coordinates = `=coordinatesR2C1` <!-- expect:value 2 -->
