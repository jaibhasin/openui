# openui-threejs

What changed for people who install the package. Versions before 1.0 can change behaviour in a minor version.

## 0.3.0

An app can see and use a running program the way a person does, under the program's own rules. See "Using a
program from outside" in the README. It works the same with `createRenderer` and `createProgram`.

### New

- **`controls`** lists everything that can be used now, with its value, its limits or choices, and the words
  next to it. An id stays with its item when a list changes.
- **`use(control, value?)`** and **`use([…steps])`** press a control or fill it in as a person would, Form
  checks included. All steps count or none, and a refusal says why.
- **`timers`** tells which Timers are running, and whether one is about to do something.
- **`renderer.lock()`** keeps people out while the app works.
- **`event.origin`** in `onAction`: `"person"`, `"host"` or `"timer"`.
- **Keyboard and screen readers** reach 3D parts that can be pressed.
- **A warning** in `onError` and `problems` when a program reads a `$name` that nothing sets, such as `$over`
  where it has a statement called `over`. It has the code `unset-state`, and the program still runs. An app
  that sets such a name itself gives it in `initialState`.

### Changed

- `run` and `read` refuse a `$name` that is neither in the program nor in `initialState`. `run` used to set it
  without a word, and `read` gave `null`.
- `run` and `use` wait for each other. `run` still starts at once when nothing is waiting.
- `createProgram`: `tap` and `targets` keep to the open tab and to what a Form allows, a Timer in a closed
  tab stands still, and a field's starting text is part of `state`, all as on the page. `tap` presses the
  first of several copies, as before; `use` refuses to guess.
- A component that builds its own `RenderContext`, in a test for example, needs the new `acting`.

### Fixed

- In `Action([@Set($n, $n + 1), $n == 1 ? a : b])` the choice reads the new `$n`. It used to read the old
  one, while a second `@Set` in the same list already read the new one. **A program that made up for this,
  by asking for `$n + 1 == 1`, now has to ask for `$n == 1`.**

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
