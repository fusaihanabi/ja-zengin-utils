import { ZENGIN_RECORD_LENGTH } from "./layout.js"

/** A forward-only window over the current chunk and any bytes carried from earlier chunks. */
export class StreamWindow {
  private readonly carry = new Uint8Array(ZENGIN_RECORD_LENGTH)
  private carryLength = 0
  private chunk: Uint8Array = new Uint8Array(0)
  private chunkIndex = 0
  private offset = 0

  /** Supply a new chunk only after read has exhausted the previous one. */
  supply(chunk: Uint8Array): void {
    this.chunk = chunk
    this.chunkIndex = 0
  }

  read(offset: number, length: number, ended: true): Uint8Array
  read(offset: number, length: number): Uint8Array | undefined
  read(offset: number, length: number, ended = false): Uint8Array | undefined {
    const skip = offset - this.offset
    if (skip >= this.carryLength) {
      this.chunkIndex += skip - this.carryLength
      this.carryLength = 0
    } else if (skip > 0) {
      this.carry.copyWithin(0, skip, this.carryLength)
      this.carryLength -= skip
    }
    this.offset = offset

    const remaining = this.chunk.length - this.chunkIndex
    if (this.carryLength === 0 && remaining >= length) {
      return this.chunk.subarray(this.chunkIndex, this.chunkIndex + length)
    }
    const copyLength = Math.min(length - this.carryLength, remaining)
    if (copyLength > 0) {
      this.carry.set(this.chunk.subarray(this.chunkIndex, this.chunkIndex + copyLength), this.carryLength)
      this.carryLength += copyLength
      this.chunkIndex += copyLength
    }
    return this.carryLength >= length || ended ? this.carry.subarray(0, Math.min(length, this.carryLength)) : undefined
  }
}
