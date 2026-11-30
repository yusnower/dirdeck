/**
 * PDF.js ships its type declarations for the package root only, while the
 * legacy ESM build (the one that still works in the macOS 13 webview) lives
 * under `legacy/build/`. Re-export the root types for the deep import so the
 * viewer gets the real API shape.
 */
declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export * from 'pdfjs-dist';
}

declare module 'pdfjs-dist/legacy/build/pdf.min.mjs' {
  export * from 'pdfjs-dist';
}
