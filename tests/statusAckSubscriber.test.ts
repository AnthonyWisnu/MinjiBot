import { EventEmitter } from "node:events";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BinaryNode, WASocket } from "@whiskeysockets/baileys";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/minjibot_test";
process.env.COMMAND_PREFIX = ".";
process.env.SUPER_OWNER_JIDS = "628000000101@s.whatsapp.net";
process.env.SESSION_DIR = "./sessions-test";
process.env.TEMP_DIR = "./tmp-test";
process.env.LOG_LEVEL = "silent";

import { registerStatusAckSubscriber } from "../src/bot/subscribers";

void test("registerStatusAckSubscriber: ACKs valid group and broadcast CB:status stanzas", async () => {
  const ws = new EventEmitter();
  const ackedNodes: BinaryNode[] = [];
  let capturedThis: unknown = null;

  const mockSocket = {
    ws,
    async sendMessageAck(this: unknown, node: BinaryNode): Promise<void> {
      capturedThis = this;
      ackedNodes.push(node);
    },
  } as unknown as WASocket;

  registerStatusAckSubscriber(mockSocket);

  const groupReactionNode: BinaryNode = {
    tag: "status",
    attrs: {
      from: "120363297786956380@g.us",
      id: "3EB0GROUPSTATUS1",
      participant: "6281111111111@s.whatsapp.net",
      type: "reaction",
      offline: "5",
    },
  };
  const broadcastMediaNode: BinaryNode = {
    tag: "status",
    attrs: {
      from: "status@broadcast",
      id: "3EB0STATUSMEDIA2",
      participant: "6282222222222@s.whatsapp.net",
      type: "media",
      offline: "0",
    },
  };

  assert.equal(ws.emit("CB:status", groupReactionNode), true);
  assert.equal(ws.emit("CB:status", broadcastMediaNode), true);
  await Promise.resolve();

  assert.equal(capturedThis, mockSocket);
  assert.deepEqual(ackedNodes, [groupReactionNode, broadcastMediaNode]);
});

void test("registerStatusAckSubscriber: ignores malformed status nodes missing id or from", async () => {
  const ws = new EventEmitter();
  const ackedNodes: BinaryNode[] = [];

  const mockSocket = {
    ws,
    async sendMessageAck(node: BinaryNode): Promise<void> {
      ackedNodes.push(node);
    },
  } as unknown as WASocket;

  registerStatusAckSubscriber(mockSocket);

  ws.emit("CB:status", { tag: "status", attrs: { from: "status@broadcast" } });
  ws.emit("CB:status", { tag: "status", attrs: { id: "ONLY_ID" } });
  await Promise.resolve();

  assert.equal(ackedNodes.length, 0);
});

void test("registerStatusAckSubscriber: safely no-ops on partial mocks and handles ACK rejections", async () => {
  registerStatusAckSubscriber({} as unknown as WASocket);
  registerStatusAckSubscriber({ ws: new EventEmitter() } as unknown as WASocket);

  const ws = new EventEmitter();
  let calls = 0;
  const mockSocket = {
    ws,
    async sendMessageAck(): Promise<void> {
      calls++;
      throw new Error("socket closed mid-ack");
    },
  } as unknown as WASocket;

  registerStatusAckSubscriber(mockSocket);
  ws.emit("CB:status", {
    tag: "status",
    attrs: {
      from: "120363297786956380@g.us",
      id: "3EB0FAILACK",
      type: "reaction",
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls, 1);
});
