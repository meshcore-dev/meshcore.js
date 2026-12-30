import test from "node:test";
import assert from "node:assert/strict";

import Constants from "../src/constants.js";
import TCPConnection from "../src/connection/tcp_connection.js";

class FakeTCPConnection extends TCPConnection {

    constructor() {
        super("127.0.0.1", 1);
        this.frames = [];
    }

    onFrameReceived(frame) {
        this.frames.push([...frame]);
    }

}

function buildFrame(payload, frameType = Constants.SerialFrameTypes.Incoming) {
    return [frameType, payload.length & 0xff, (payload.length >> 8) & 0xff, ...payload];
}

test("TCP parses a well formed frame", () => {
    const connection = new FakeTCPConnection();
    connection.onSocketDataReceived(buildFrame([0x00, 0x01, 0x02, 0x03]));

    assert.deepEqual(connection.frames, [[0x00, 0x01, 0x02, 0x03]]);
    assert.deepEqual(connection.readBuffer, []);
});

test("TCP resynchronizes after boot noise containing a stray 0x3e", () => {
    const connection = new FakeTCPConnection();
    const noise = [...new TextEncoder().encode("boot> ready\r\n")];
    connection.onSocketDataReceived([...noise, ...buildFrame([0x00, 0x01, 0x02, 0x03])]);

    assert.deepEqual(connection.frames, [[0x00, 0x01, 0x02, 0x03]]);
    assert.deepEqual(connection.readBuffer, []);
});

test("TCP recovers when a stray 0x3e is followed by valid frames", () => {
    const connection = new FakeTCPConnection();
    connection.onSocketDataReceived([Constants.SerialFrameTypes.Incoming, 0x20, 0x72]);

    for(let i = 0; i < 20; i++){
        connection.onSocketDataReceived(buildFrame([i]));
    }

    assert.deepEqual(connection.frames.map((frame) => frame[0]), Array.from({ length: 20 }, (_, i) => i));
    assert.deepEqual(connection.readBuffer, []);
});

test("TCP accepts a frame at the maximum frame length", () => {
    const connection = new FakeTCPConnection();
    const payload = new Array(Constants.MaxFrameLength).fill(0x41);
    connection.onSocketDataReceived(buildFrame(payload));

    assert.deepEqual(connection.frames, [payload]);
    assert.deepEqual(connection.readBuffer, []);
});

test("TCP rejects an oversized frame header and keeps parsing later frames", () => {
    const connection = new FakeTCPConnection();
    const oversized = buildFrame(new Array(Constants.MaxFrameLength + 1).fill(0x41));
    connection.onSocketDataReceived([...oversized, ...buildFrame([0x07, 0x08])]);

    assert.deepEqual(connection.frames, [[0x07, 0x08]]);
    assert.deepEqual(connection.readBuffer, []);
});

test("TCP waits for the rest of a valid frame split across chunks", () => {
    const connection = new FakeTCPConnection();
    const frame = buildFrame([0x00, 0x01, 0x02, 0x03]);
    connection.onSocketDataReceived(frame.slice(0, 3));
    assert.deepEqual(connection.frames, []);
    connection.onSocketDataReceived(frame.slice(3));

    assert.deepEqual(connection.frames, [[0x00, 0x01, 0x02, 0x03]]);
    assert.deepEqual(connection.readBuffer, []);
});
