// Tests run under vitest (vite), which expands `import.meta.glob` at build time. This declares the
// small part of it the tests use, without depending on vite's own types.
interface ImportMeta {
  glob<T = unknown>(
    pattern: string | string[],
    options?: { eager: true; query?: string; import?: string },
  ): Record<string, T>;
}
