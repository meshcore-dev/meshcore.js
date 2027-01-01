import assert from "node:assert/strict";
import { test } from "node:test";
import Connection from "../src/connection/connection.js";
import Constants from "../src/constants.js";

const { CommandCodes, ResponseCodes } = Constants;
const data = Uint8Array.from({ length: 8192 }, (_, index) => index % 251);
const signature = new Uint8Array(64).fill(42);

class SigningDevice extends Connection {
    chunks = [];
    stallAfter = Infinity;

    async sendToRadioFrame(frame) {
        let reply;
        switch (frame[0]) {
            case CommandCodes.SignStart:
                if (this.stallAfter === 0) return;
                reply = [ResponseCodes.SignStart, 0, 0, 32, 0, 0];
                break;
            case CommandCodes.SignData:
                this.chunks.push(frame.slice(1));
                if (this.chunks.length === this.stallAfter) return;
                reply = [ResponseCodes.Ok];
                break;
            case CommandCodes.SignFinish:
                reply = [ResponseCodes.Signature, ...signature];
                break;
        }
        setTimeout(() => this.onFrameReceived(Uint8Array.from(reply)), 200);
    }
}

test("signs 8 KiB with steady replies over more than 10 seconds", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const device = new SigningDevice();
    const result = device.sign(data);
    for (let elapsed = 0; elapsed < 14000; elapsed += 200) {
        t.mock.timers.tick(200);
    }
    assert.deepEqual(await result, signature);
    assert.equal(device.chunks.length, 64);
    assert.deepEqual(Buffer.concat(device.chunks), Buffer.from(data));
});

test("times out 10 seconds after the last signing reply", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const stallAfter of [0, 3]) {
        const device = new SigningDevice();
        device.stallAfter = stallAfter;
        const result = device.sign(data);
        let settled = false;
        const rejection = assert.rejects(result, (error) => error === "timeout");
        result.catch(() => { settled = true; });

        for (let reply = 0; reply < stallAfter; reply++) {
            t.mock.timers.tick(200);
        }
        t.mock.timers.tick(9999);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(settled, false);
        t.mock.timers.tick(1);
        await rejection;
        assert.equal(device.chunks.length, stallAfter);
        assert.equal([...device.eventListenersMap.values()].flat().length, 0);
    }
});
