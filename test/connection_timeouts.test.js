import assert from "node:assert/strict";
import test from "node:test";

import BufferWriter from "../src/buffer_writer.js";
import Constants from "../src/constants.js";
import Connection from "../src/connection/connection.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const listenerCount = (connection, event) => (connection.eventListenersMap.get(event) || []).length;

class SilentConnection extends Connection {
    async sendToRadioFrame() {}
}

test("deviceQuery resolves on DeviceInfo and removes listeners", async () => {
    const connection = new SilentConnection();

    const pending = connection.deviceQuery(Constants.SupportedCompanionProtocolVersion, 1000);
    connection.emit(Constants.ResponseCodes.DeviceInfo, { name: "test" });

    assert.deepEqual(await pending, { name: "test" });
    assert.equal(listenerCount(connection, Constants.ResponseCodes.DeviceInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("deviceQuery rejects with timeout and cleans up listeners", async () => {
    const connection = new SilentConnection();

    const pending = connection.deviceQuery(Constants.SupportedCompanionProtocolVersion, 20);
    await assert.rejects(pending, (error) => error === "timeout");

    assert.equal(listenerCount(connection, Constants.ResponseCodes.DeviceInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("deviceQuery rejects on Err and removes listeners", async () => {
    const connection = new SilentConnection();

    const pending = connection.deviceQuery(Constants.SupportedCompanionProtocolVersion, 1000);
    connection.emit(Constants.ResponseCodes.Err, {});
    await assert.rejects(pending);

    assert.equal(listenerCount(connection, Constants.ResponseCodes.DeviceInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("deviceQuery cleans up listeners when sending throws", async () => {
    const connection = new SilentConnection();
    connection.sendCommandDeviceQuery = async () => {
        throw new Error("send failed");
    };

    await assert.rejects(connection.deviceQuery(Constants.SupportedCompanionProtocolVersion, 1000), /send failed/);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.DeviceInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("onConnected emits connected when a device accepts writes but never answers", async () => {
    const connection = new SilentConnection();
    let connected = false;
    connection.on("connected", () => {
        connected = true;
    });

    const startedAt = Date.now();
    await connection.onConnected(20);
    await wait(10);

    assert.equal(connected, true);
    assert.ok(Date.now() - startedAt >= 15);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.DeviceInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("getSelfInfo resolves on SelfInfo and removes listener", async () => {
    const connection = new SilentConnection();

    const pending = connection.getSelfInfo(1000);
    connection.emit(Constants.ResponseCodes.SelfInfo, { name: "test" });

    assert.deepEqual(await pending, { name: "test" });
    assert.equal(listenerCount(connection, Constants.ResponseCodes.SelfInfo), 0);
});

test("getSelfInfo rejects with timeout and cleans up listener", async () => {
    const connection = new SilentConnection();

    const pending = connection.getSelfInfo(20);
    await assert.rejects(pending, (error) => error === "timeout");

    assert.equal(listenerCount(connection, Constants.ResponseCodes.SelfInfo), 0);
});

test("getChannel rejects with timeout and cleans up listeners", async () => {
    const connection = new SilentConnection();

    const pending = connection.getChannel(0, 20);
    await assert.rejects(pending, (error) => error === "timeout");

    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("getChannels returns after the channel timeout and removes listeners", async () => {
    const connection = new SilentConnection();

    const channels = await connection.getChannels(20);

    assert.deepEqual(channels, []);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});
