# Coordinate tables and forward references

The top-left displayed cell is R1C1; the delimiter row is not counted.

`=table:costs` <!-- expect:structure region-table -->

| Item | Amount |
| --- | ---: |
| Total | `=R3C2 + R4C2` |
| Materials | 12.50:ex |
| Shipping | 7.25:ex |

`=bottom` <!-- expect:structure region-bottom -->

Total:ex = `=costsR2C2` <!-- expect:value 19.75 -->
Expenses = `=sum@ex` <!-- expect:value 19.75 -->
Contributors = `=list:ex` <!-- expect:value Total -->
Noncontiguous = `=costsR3C2 + costsR4C2` <!-- expect:value 19.75 -->
Missing = `=costsR99C1` <!-- expect:error unknown-variable -->

## A forward reference from the first displayed row

`=table:forward` <!-- expect:structure region-table -->

| `=R2C1 + 1` |
| --- |
| 4 |

`=bottom` <!-- expect:structure region-bottom -->

Forward result = `=forwardR1C1` <!-- expect:value 5 -->

## Circular inputs do not publish partial values

`=table:cycle` <!-- expect:structure region-table -->

| A | B |
| --- | --- |
| `=R2C2` | `=R2C1` |

`=bottom` <!-- expect:structure region-bottom -->

Failed = `=cycleR2C1` <!-- expect:error unbound-variable -->
