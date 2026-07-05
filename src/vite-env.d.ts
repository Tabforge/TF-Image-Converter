/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module '*.wasm?url' {
  const content: string;
  export default content;
}

declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  const content: any;
  export default content;
}

declare module 'icojs' {
  const content: any;
  export default content;
}

declare module 'gifuct-js' {
  const parseGIF: (buffer: ArrayBuffer) => any;
  const decompressFrames: (gif: any, buildPatch: boolean) => any[];
}
