import { ZENGIN_RECORD_LENGTH } from "./layout.js";
/** A forward-only window over the current chunk and any bytes carried from earlier chunks. */
export class StreamWindow {
    constructor() {
        this.carry = new Uint8Array(ZENGIN_RECORD_LENGTH);
        this.carryLength = 0;
        this.chunk = new Uint8Array(0);
        this.chunkIndex = 0;
        this.offset = 0;
    }
    /** Supply a new chunk only after read has exhausted the previous one. */
    supply(chunk) {
        this.chunk = chunk;
        this.chunkIndex = 0;
    }
    read(offset, length, ended = false) {
        const skip = offset - this.offset;
        if (skip >= this.carryLength) {
            this.chunkIndex += skip - this.carryLength;
            this.carryLength = 0;
        }
        else if (skip > 0) {
            this.carry.copyWithin(0, skip, this.carryLength);
            this.carryLength -= skip;
        }
        this.offset = offset;
        const remaining = this.chunk.length - this.chunkIndex;
        if (this.carryLength === 0 && remaining >= length) {
            return this.chunk.subarray(this.chunkIndex, this.chunkIndex + length);
        }
        const copyLength = Math.min(length - this.carryLength, remaining);
        if (copyLength > 0) {
            this.carry.set(this.chunk.subarray(this.chunkIndex, this.chunkIndex + copyLength), this.carryLength);
            this.carryLength += copyLength;
            this.chunkIndex += copyLength;
        }
        return this.carryLength >= length || ended ? this.carry.subarray(0, Math.min(length, this.carryLength)) : undefined;
    }
}
