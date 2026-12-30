import test from "node:test";
import assert from "node:assert/strict";

import Constants from "../src/constants.js";
import SerialConnection from "../src/connection/serial_connection.js";

class FakeSerialConnection extends SerialConnection {

    constructor() {
        super();
        this.frames = [];
    }

    async write() {}

    onFrameReceived(frame) {
        this.frames.push([...frame]);
    }

}

function buildFrame(payload, frameType = Constants.SerialFrameTypes.Incoming) {
    return [frameType, payload.length & 0xff, (payload.length >> 8) & 0xff, ...payload];
}

test("parses a well formed frame", async () => {
    const connection = new FakeSerialConnection();
    await connection.onDataReceived(buildFrame([0x00, 0x01, 0x02, 0x03]));

    assert.deepEqual(connection.frames, [[0x00, 0x01, 0x02, 0x03]]);
    assert.deepEqual(connection.readBuffer, []);
});

test("resynchronizes after leading noise containing a stray 0x3e", async () => {
    const connection = new FakeSerialConnection();
    const noise = [...new TextEncoder().encode("boot> ready\r\n")];
    await connection.onDataReceived([...noise, ...buildFrame([0x00, 0x01, 0x02, 0x03])]);

    assert.deepEqual(connection.frames, [[0x00, 0x01, 0x02, 0x03]]);
    assert.deepEqual(connection.readBuffer, []);
});

test("recovers when a stray 0x3e is followed by more valid frames", async () => {
    const connection = new FakeSerialConnection();
    await connection.onDataReceived([Constants.SerialFrameTypes.Incoming, 0x20, 0x72]);

    for(let i = 0; i < 20; i++){
        await connection.onDataReceived(buildFrame([i]));
    }

    assert.deepEqual(connection.frames.map((frame) => frame[0]), Array.from({ length: 20 }, (_, i) => i));
    assert.deepEqual(connection.readBuffer, []);
});

test("accepts a frame at the maximum frame length", async () => {
    const connection = new FakeSerialConnection();
    const payload = new Array(Constants.MaxFrameLength).fill(0x41);
    await connection.onDataReceived(buildFrame(payload));

    assert.deepEqual(connection.frames, [payload]);
    assert.deepEqual(connection.readBuffer, []);
});

test("rejects a frame header larger than the maximum frame length", async () => {
    const connection = new FakeSerialConnection();
    const payload = new Array(Constants.MaxFrameLength + 1).fill(0x41);
    await connection.onDataReceived(buildFrame(payload));

    assert.deepEqual(connection.frames, []);
    // Remaining noise shorter than a frame header is left for the next chunk.
    assert.ok(connection.readBuffer.length < 3);
});

test("waits for the rest of a valid frame split across chunks", async () => {
    const connection = new FakeSerialConnection();
    const frame = buildFrame([0x00, 0x01, 0x02, 0x03]);
    await connection.onDataReceived(frame.slice(0, 3));
    assert.deepEqual(connection.frames, []);
    await connection.onDataReceived(frame.slice(3));

    assert.deepEqual(connection.frames, [[0x00, 0x01, 0x02, 0x03]]);
    assert.deepEqual(connection.readBuffer, []);
});
