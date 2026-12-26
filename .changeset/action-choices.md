---
"@openuidev/lang-core": patch
---

A choice inside `Action([...])` is now made when its turn comes. In `Action([@Set($n, $n + 1), $n == 1 ? a : b])` the condition used to read the `$n` from before the `@Set`, while a later `@Set` in the same list already read the new one.
