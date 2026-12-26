---
"@openuidev/lang-core": patch
---

A renderer can ask for a warning about each `$name` that a program reads but nothing sets: `createRendererRuntime({ reportUnsetState: true })`. It reaches `onError` once the program is complete, with the code `unset-state`, and names the statement that was probably meant.
