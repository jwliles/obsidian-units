---
title: 15-unnamed-table-resolution
aliases:
  - 15 unnamed table resolution
---

# 15-unnamed-table-resolution

## First unnamed table

`=table` <!-- expect:structure region-table -->

| Label | Value |
| ----- | ----- |
| First | 12    |

`=bottom` <!-- expect:structure region-bottom -->

First captured = `=R2C2` <!-- expect:value 12 -->

## Second unnamed table

`=table` <!-- expect:structure region-table -->

| Label  | Value |
| ------ | ----- |
| Second | 34    |

`=bottom` <!-- expect:structure region-bottom -->

Second captured = `=R2C2` <!-- expect:value 34 -->
First carried forward = `=First captured` <!-- expect:value 12 -->
Current unnamed = `=R2C2` <!-- expect:value 34 -->
