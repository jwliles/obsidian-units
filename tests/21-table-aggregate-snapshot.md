---
title: 21-table-aggregate-snapshot
---

# Table-local memberships and the incoming cascade are independent

Existing:ex = `=7` <!-- expect:value 7 -->

## A table-local aggregate can precede its members

`=table:expenses` <!-- expect:structure region-table -->

| Item | Amount |
| ---- | ------ |
| Table total | `=sumt:ex` |
| Food | 25:ex |
| Fuel | 40:ex |
| Incoming total | `=sum:ex` |
| Table count | `=countt:ex` |
| Incoming count | `=count:ex` |
| Direct total | `=R3C2 + R4C2` |

`=bottom` <!-- expect:structure region-bottom -->

Table total = `=expensesR2C2` <!-- expect:value 65 -->
Incoming = `=expensesR5C2` <!-- expect:value 7 -->
Table count = `=expensesR6C2` <!-- expect:value 2 -->
Incoming count = `=expensesR7C2` <!-- expect:value 1 -->
Direct total = `=expensesR8C2` <!-- expect:value 65 -->
Global unchanged = `=sum:ex` <!-- expect:value 7 -->
Global count unchanged = `=count:ex` <!-- expect:value 1 -->
Contributors = `=list:ex` <!-- expect:value Existing -->
No implicit table history = `=sum:expensesR2C2` <!-- expect:error unknown-group -->
No table regional record = `=sum:>` <!-- expect:error unknown-region -->
Local unchanged = `=sum@ex` <!-- expect:value 7 -->

## One explicit export adds one ordinary member

Expenses:ex = `=expensesR2C2` <!-- expect:value 65 -->
Global after export = `=sum:ex` <!-- expect:value 72 -->
Global count after export = `=count:ex` <!-- expect:value 2 -->
New local = `=sum@ex` <!-- expect:value 65 -->

## The same sigil in a later table has independent memberships

`=table:other` <!-- expect:structure region-table -->

| Item | Amount |
| ---- | ------ |
| Food | 1:ex |
| Fuel | 2:ex |
| Table total | `=sumt:ex` |
| Incoming total | `=sum:ex` |
| Table count | `=countt:ex` |

`=bottom` <!-- expect:structure region-bottom -->

Other table total = `=otherR4C2` <!-- expect:value 3 -->
Other incoming = `=otherR5C2` <!-- expect:value 72 -->
Other table count = `=otherR6C2` <!-- expect:value 2 -->
Global still unchanged = `=sum:ex` <!-- expect:value 72 -->
Original table preserved = `=expensesR2C2` <!-- expect:value 65 -->
Captured incoming = `=Incoming` <!-- expect:value 7 -->
