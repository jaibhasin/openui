// Lets TypeScript import a file's text: `import css from "./theme.css?raw"` (vite and the tsdown
// build both inline it as a string).
declare module "*?raw" {
  const text: string;
  export default text;
}
