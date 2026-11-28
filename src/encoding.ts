const typedArrayTag = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag)?.get

/** Use the intrinsic tag so Node buffers and cross-realm byte views are accepted. */
export function isByteArray(value: unknown): value is Uint8Array {
  return typedArrayTag?.call(value) === "Uint8Array"
}

/** Single-byte JIS repertoire shared by the supported Shift_JIS/Windows-31J subset. */
export function decodeJisByte(byte: number): string | undefined {
  if (byte >= 0x20 && byte <= 0x7e) return String.fromCharCode(byte)
  if (byte >= 0xa1 && byte <= 0xdf) return String.fromCharCode(byte + 0xff61 - 0xa1)
  return undefined
}

/** The caller has already validated against the field's single-byte repertoire. */
export function encodeJisText(bytes: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    bytes[offset + index] = code >= 0xff61 ? code - 0xff61 + 0xa1 : code
  }
}

export function hasUnicodeBom(bytes: Uint8Array): boolean {
  return (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    (bytes[0] === 0xff && bytes[1] === 0xfe) ||
    (bytes[0] === 0xfe && bytes[1] === 0xff) ||
    (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff)
}
