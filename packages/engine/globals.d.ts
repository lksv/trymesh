// The globals the engine uses beyond ES2022, for the type check of the engine alone
// (tsconfig.json here): the text codecs of the WHATWG Encoding standard, which every browser and
// Node have. Only what the engine calls; the root type check reads the full ones of DOM.
interface TextEncoder { encode(input?: string): Uint8Array }
declare var TextEncoder: { new (): TextEncoder };
interface TextDecoder { readonly encoding: string; decode(input?: Uint8Array): string }
declare var TextDecoder: { new (label?: string, options?: { fatal?: boolean }): TextDecoder };
