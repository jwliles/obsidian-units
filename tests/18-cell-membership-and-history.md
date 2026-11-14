---
title: 18-cell-membership-and-history
aliases:
  - 18 cell membership and history
---

# Table memberships are isolated; exports create ordinary records

`=top:ordinary` <!-- expect:structure region-top -->
Seed = `=3` <!-- expect:value 3 -->
`=bottom` <!-- expect:structure region-bottom -->

`=table:ledger` <!-- expect:structure region-table -->

| Item | Amount |
| ---- | ------ |
| A | 5.00:expense |
| B | 7.50:expense |
| C | 2.00:other |
| Total | `=sumt:expense` |
| Count | `=countt:expense` |
| Contributors | `=listt:expense` |

`=bottom` <!-- expect:structure region-bottom -->

Table total = `=ledgerR5C2` <!-- expect:value 12.50 -->
Table count = `=ledgerR6C2` <!-- expect:value 2 -->
Table contributors = `=ledgerR7C2` <!-- expect:value ledgerR2C2, ledgerR3C2 -->
No global membership = `=sum:expense` <!-- expect:error unknown-group -->
No local membership = `=sum@expense` <!-- expect:error unknown-local-group -->
No implicit cell history = `=sum:ledgerR2C2` <!-- expect:error unknown-group -->
Ordinary region preserved = `=sum:>` <!-- expect:value 3 -->
Named region preserved = `=sum:>ordinary` <!-- expect:value 3 -->

## Only explicit exports contribute to the ordinary cascade

Expenses:expense = `=ledgerR5C2` <!-- expect:value 12.50 -->
First local expenses = `=sum@expense` <!-- expect:value 12.50 -->
Completed local reread = `=count@expense` <!-- expect:value 1 -->
Carried:expense = `=ledgerR4C2` <!-- expect:value 2.00 -->
All expenses = `=sum:expense` <!-- expect:value 14.50 -->
New local expenses = `=sum@expense` <!-- expect:value 2.00 -->
All contributors = `=list:expense` <!-- expect:value Expenses, Carried -->
Source memberships not exported = `=sum:other` <!-- expect:error unknown-group -->
Table function outside table = `=sumt:expense` <!-- expect:error table-aggregate-context -->
