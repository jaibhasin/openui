# openui-threejs

What changed for people who install the package. Versions before 1.0 can change behaviour in a minor version.

## 0.2.0

A program can now hold a small app: a to-do list, a game with an opponent, a quiz, a simulation. See "Widgets
with rules of their own" in the README.

### New

- **Functions** in both libraries: `@Range @Concat @Replace @Slice @Includes @Shuffle @Merge` for lists,
  `@Split @Join @Lower` for text, `@Random`, `@Now`, and `@Pow @Sqrt @Sin @Cos`.
- **`Timer(seconds, action, running?)`** runs an action every so many seconds, or once with 0.
- **`Toggle`** takes an action as its fourth argument, so it can tick off one item of a list.
- **`Figure`** takes `turn`: from which side it is seen. `{turn: 0}` looks at a board from the front.
- **Enter in a `Form`** presses its first primary Button.
- **`renderer.run(action)`** and **`renderer.read(expression)`** let the page act in a running program, and ask it
  for a value.
- **`openui-threejs/headless`** runs a program without a page and without three.js, to test one or to act in it on
  a server.

### Changed

- A Button whose action is `Action([])` is disabled. It used to look as if it could be pressed.
- WebGL starts with the first Figure. A reply with only text and controls never starts it.
- OpenUI's parser and runtime, `@openuidev/lang-core`, are built into the package. It is no longer a dependency.

### Fixed

- A nested `@Each` that uses the same variable name as the loop around it reads its own items. It used to read the
  outer one.

## 0.1.2

- A Figure's background colour stays inside its box.

## 0.1.1

- The README links the live demo.

## 0.1.0

- First release.
