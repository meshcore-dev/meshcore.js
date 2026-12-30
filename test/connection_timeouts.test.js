import assert from "node:assert/strict";
import test from "node:test";

import Constants from "../src/constants.js";
import Connection from "../src/connection/connection.js";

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

test("onConnected emits connected after timeout when a device accepts writes but never answers", async () => {
    const connection = new SilentConnection();
    const connected = new Promise((resolve) => connection.on("connected", resolve));

    const startedAt = Date.now();
    await connection.onConnected(20);
    const elapsed = Date.now() - startedAt;
    await connected;

    assert.ok(elapsed >= 15);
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

test("getSelfInfo rejects and cleans up listener when sending fails", async () => {
    const connection = new SilentConnection();
    connection.sendCommandAppStart = async () => {
        throw new Error("send failed");
    };

    await assert.rejects(connection.getSelfInfo(1000), /send failed/);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.SelfInfo), 0);
});

test("getChannel resolves on ChannelInfo and removes listeners", async () => {
    const connection = new SilentConnection();

    const pending = connection.getChannel(0, 1000);
    connection.emit(Constants.ResponseCodes.ChannelInfo, { name: "test" });

    assert.deepEqual(await pending, { name: "test" });
    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("getChannel rejects on Err and removes listeners", async () => {
    const connection = new SilentConnection();

    const pending = connection.getChannel(0, 1000);
    connection.emit(Constants.ResponseCodes.Err, {});
    await assert.rejects(pending);

    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("getChannel rejects with timeout and cleans up listeners", async () => {
    const connection = new SilentConnection();

    const pending = connection.getChannel(0, 20);
    await assert.rejects(pending, (error) => error === "timeout");

    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

class ChannelResponseConnection extends SilentConnection {
    constructor(replies) {
        super();
        this.replies = replies;
        this.requested = [];
    }

    async sendCommandGetChannel(channelIdx) {
        this.requested.push(channelIdx);
        const reply = this.replies[channelIdx];
        if(reply === "timeout"){
            return;
        }
        if(reply === "err"){
            this.emit(Constants.ResponseCodes.Err, {});
            return;
        }
        this.emit(Constants.ResponseCodes.ChannelInfo, reply);
    }
}

test("getChannels stops on Err after collecting the available channels", async () => {
    const connection = new ChannelResponseConnection([
        { name: "Public" },
        { name: "Test" },
        "err",
    ]);

    const channels = await connection.getChannels(1000);

    assert.deepEqual(channels, [{ name: "Public" }, { name: "Test" }]);
    assert.deepEqual(connection.requested, [0, 1, 2]);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("getChannels rejects on timeout instead of returning a partial list", async () => {
    const connection = new ChannelResponseConnection([
        { name: "Public" },
        { name: "Test" },
        "timeout",
    ]);

    await assert.rejects(connection.getChannels(20), (error) => error === "timeout");

    assert.deepEqual(connection.requested, [0, 1, 2]);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("getChannels rejects on timeout on the first channel", async () => {
    const connection = new ChannelResponseConnection(["timeout"]);

    await assert.rejects(connection.getChannels(20), (error) => error === "timeout");

    assert.deepEqual(connection.requested, [0]);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});

test("getChannels rejects when sending a channel request fails", async () => {
    const connection = new ChannelResponseConnection([]);
    connection.sendCommandGetChannel = async () => {
        throw new Error("send failed");
    };

    await assert.rejects(connection.getChannels(1000), /send failed/);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.ChannelInfo), 0);
    assert.equal(listenerCount(connection, Constants.ResponseCodes.Err), 0);
});
