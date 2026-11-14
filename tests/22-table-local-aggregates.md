---
title: 22-table-local-aggregates
---

# Table-local reducers share the existing numeric and filter rules

`=table:stats` <!-- expect:structure region-table -->

| Item | Value |
| --- | --- |
| Sum before inputs | `=sumt:g` |
| A | 1.10:g:a |
| B | 3.30:g:b |
| C | 5.50:g:a |
| Average | `=avgt:g` |
| Count | `=countt:g` |
| Minimum | `=mint:g` |
| Maximum | `=maxt:g` |
| Median | `=mediant:g` |
| Labels | `=listt:g` |
| Filtered | `=sumt:g{a}{!b}` |
| Composite | `=sumt:g + avgt:g` |

`=bottom` <!-- expect:structure region-bottom -->

Sum = `=statsR2C2` <!-- expect:value 9.90 -->
Average = `=statsR6C2` <!-- expect:value 3.30 -->
Count = `=statsR7C2` <!-- expect:value 3 -->
Minimum = `=statsR8C2` <!-- expect:value 1.10 -->
Maximum = `=statsR9C2` <!-- expect:value 5.50 -->
Median = `=statsR10C2` <!-- expect:value 3.30 -->
Labels = `=statsR11C2` <!-- expect:value statsR3C2, statsR4C2, statsR5C2 -->
Filtered = `=statsR12C2` <!-- expect:value 6.60 -->
Composite = `=statsR13C2` <!-- expect:value 13.20 -->
No document group = `=sum:g` <!-- expect:error unknown-group -->
No document coordinate history = `=sum:statsR3C2` <!-- expect:error unknown-group -->

## Aggregate self-membership is a dependency cycle

`=table:cycle` <!-- expect:structure region-table -->

| Item | Value |
| --- | --- |
| Input | 4:g |
| Self-selected | Total:g = `=sumt:g` |
| Independent | 6 |

`=bottom` <!-- expect:structure region-bottom -->

Cycle fails = `=cycleR3C2` <!-- expect:error unbound-variable -->
Independent survives = `=cycleR4C2` <!-- expect:value 6 -->

## A filter can remove the self-dependency before evaluation

`=table:excluded` <!-- expect:structure region-table -->

| Item | Value |
| --- | --- |
| Input | 4:g |
| Excluded total | Total:g:summary = `=sumt:g{!summary}` |

`=bottom` <!-- expect:structure region-bottom -->

Excluded total = `=excludedR3C2` <!-- expect:value 4 -->
No leaked label = `=sum:Total` <!-- expect:error unknown-group -->
