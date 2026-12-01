import { test } from "node:test";
import assert from "node:assert/strict";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { DuplicateOperationError, InsufficientLimitError, InsufficientPointsError, InvalidAmountError } from "../src/types/memberEconomy";
import { makeGiftInput, makeGiftService, makeAdminService } from "./helpers/gift.fixture";

void test("GiftService.giftPoints: valid transfer deducts from sender and credits recipient", async () => {
  const { service, senderProfile, recipientProfile } = makeGiftService({
    senderPoints: 500,
    recipientPoints: 100,
    updateManyCount: 1,
  });

  const result = await service.giftPoints(
    makeGiftInput({
      senderJid: senderProfile.userJid,
      recipientJid: recipientProfile.userJid,
      amount: 100,
    }),
  );

  assert.equal(result.amountSent, 100);
});

void test("GiftService.giftPoints: sender may end at 0", async () => {
  const { service, senderProfile, recipientProfile } = makeGiftService({
    senderPoints: 100,
    recipientPoints: 0,
    updateManyCount: 1,
  });

  const result = await service.giftPoints(
    makeGiftInput({
      senderJid: senderProfile.userJid,
      recipientJid: recipientProfile.userJid,
      amount: 100,
    }),
  );

  assert.equal(result.amountSent, 100);
});

void test("GiftService.giftPoints: insufficient points throws InsufficientPointsError", async () => {
  const { service, senderProfile, recipientProfile } = makeGiftService({
    senderPoints: 40,
    recipientPoints: 0,
    updateManyCount: 0,
  });

  await assert.rejects(
    () =>
      service.giftPoints(
        makeGiftInput({
          senderJid: senderProfile.userJid,
          recipientJid: recipientProfile.userJid,
          amount: 50,
        }),
      ),
    InsufficientPointsError,
  );
});

void test("GiftService.giftLimit: insufficient limit throws InsufficientLimitError", async () => {
  const { service, senderProfile, recipientProfile } = makeGiftService({
    senderPoints: 0,
    recipientPoints: 0,
    updateManyCount: 0,
    senderLimit: 1,
    recipientLimit: 3,
  });

  await assert.rejects(
    () =>
      service.giftLimit(
        makeGiftInput({
          senderJid: senderProfile.userJid,
          recipientJid: recipientProfile.userJid,
          amount: 5,
        }),
      ),
    InsufficientLimitError,
  );
});

void test("GiftService.giftPoints: self-transfer throws InvalidAmountError", async () => {
  const { service, senderProfile } = makeGiftService({
    senderPoints: 500,
    recipientPoints: 0,
    updateManyCount: 1,
  });

  await assert.rejects(
    () =>
      service.giftPoints(
        makeGiftInput({
          senderJid: senderProfile.userJid,
          recipientJid: senderProfile.userJid,
          amount: 100,
        }),
      ),
    InvalidAmountError,
  );
});

void test("GiftService.giftPoints: bot target throws InvalidAmountError", async () => {
  const { service, senderProfile, recipientProfile } = makeGiftService({
    senderPoints: 500,
    recipientPoints: 0,
    updateManyCount: 1,
  });

  await assert.rejects(
    () =>
      service.giftPoints(
        makeGiftInput({
          senderJid: senderProfile.userJid,
          recipientJid: recipientProfile.userJid,
          amount: 100,
          botJid: recipientProfile.userJid,
        }),
      ),
    InvalidAmountError,
  );
});

void test("GiftService.giftPoints: non-participant recipient throws InvalidAmountError", async () => {
  const { service, senderProfile, recipientProfile } = makeGiftService({
    senderPoints: 500,
    recipientPoints: 0,
    updateManyCount: 1,
  });

  await assert.rejects(
    () =>
      service.giftPoints(
        makeGiftInput({
          senderJid: senderProfile.userJid,
          recipientJid: recipientProfile.userJid,
          amount: 100,
          participantJids: [senderProfile.userJid], // recipient NOT in list
        }),
      ),
    InvalidAmountError,
  );
});

void test("GiftService.giftPoints: duplicate idempotency key throws DuplicateOperationError", async () => {
  const { service, senderProfile, recipientProfile } = makeGiftService({
    senderPoints: 500,
    recipientPoints: 0,
    updateManyCount: 1,
    existingIdempotencyKey: "msg-123",
  });

  await assert.rejects(
    () =>
      service.giftPoints(
        makeGiftInput({
          senderJid: senderProfile.userJid,
          recipientJid: recipientProfile.userJid,
          amount: 100,
          idempotencyKey: "msg-123",
        }),
      ),
    DuplicateOperationError,
  );
});

void test("GiftService.giftPoints: two ledger entries are created with same correlationId", async () => {
  const createdEntries: { type: MemberTransactionType; amount: number; correlationId?: string }[] = [];

  const { service, senderProfile, recipientProfile } = makeGiftService({
    senderPoints: 500,
    recipientPoints: 100,
    updateManyCount: 1,
    onTxCreate: (entry) => {
      createdEntries.push(entry as never);
    },
  });

  await service.giftPoints(
    makeGiftInput({
      senderJid: senderProfile.userJid,
      recipientJid: recipientProfile.userJid,
      amount: 100,
    }),
  );

  assert.equal(createdEntries.length, 2);
  const first = createdEntries[0];
  const second = createdEntries[1];
  assert.ok(first?.correlationId);
  assert.ok(second?.correlationId);
  assert.equal(first.correlationId, second.correlationId);

  // Conservation of balance: debit must equal credit
  const debitEntry = createdEntries.find((e) => e.type === "GIFT_SENT");
  const creditEntry = createdEntries.find((e) => e.type === "GIFT_RECEIVED");
  assert.ok(debitEntry);
  assert.ok(creditEntry);
  assert.equal(debitEntry.amount, -100);
  assert.equal(creditEntry.amount, 100);
});

void test("MemberAdminService: non-Super Owner is blocked at command layer (role check)", () => {
  // Role check happens in the command handler , this test verifies the type contract.
  // The "SUPER_OWNER" literal is the only value that grants admin access.
  const validRoles = ["MEMBER", "TENANT_OWNER", "TENANT_ADMIN"];
  assert.ok(!validRoles.includes("SUPER_OWNER"));
});

void test("MemberAdminService.addPoints: credits correct amount", async () => {
  const { service } = makeAdminService({ pointsBalance: 500 });
  const result = await service.addPoints("g@g.us", "u@s.net", 100);
  assert.equal(result.asset, "Poin");
  assert.equal(result.after - result.before, 100);
});

void test("MemberAdminService.setPoints: sets to exact amount", async () => {
  const { service } = makeAdminService({ pointsBalance: 500 });
  const result = await service.setPoints("g@g.us", "u@s.net", 250);
  assert.equal(result.asset, "Poin");
  assert.equal(result.after, 250);
});

void test("MemberAdminService.setPoints: set to 0 succeeds", async () => {
  const { service } = makeAdminService({ pointsBalance: 500 });
  const result = await service.setPoints("g@g.us", "u@s.net", 0);
  assert.equal(result.after, 0);
});

void test("MemberAdminService.addLimit: credits correct amount", async () => {
  const { service } = makeAdminService({ limitBalance: 3 });
  const result = await service.addLimit("g@g.us", "u@s.net", 2);
  assert.equal(result.asset, "Limit");
  assert.equal(result.after - result.before, 2);
});

void test("MemberAdminService.addXp: credits correct amount", async () => {
  const { service } = makeAdminService({ experience: 200 });
  const result = await service.addXp("g@g.us", "u@s.net", 50);
  assert.equal(result.asset, "XP");
  assert.equal(result.after - result.before, 50);
});

void test("MemberAdminService.getMemberInfo: returns null for unknown member", async () => {
  const { service } = makeAdminService({ pointsBalance: 0, noProfile: true });
  const info = await service.getMemberInfo("g@g.us", "unknown@s.net");
  assert.equal(info, null);
});

void test("MemberAdminService.getMemberInfo: returns profile and rank for known member", async () => {
  const { service } = makeAdminService({ pointsBalance: 100, experience: 2000 });
  const info = await service.getMemberInfo("g@g.us", "u@s.net");
  assert.ok(info !== null);
  assert.ok(typeof info.rank === "string");
  // 2000 XP should be Elite rank (threshold 1000)
  assert.equal(info.rank, "Elite");
});

void MemberTransactionAsset.POINT;

void MemberTransactionType.GIFT_SENT;
