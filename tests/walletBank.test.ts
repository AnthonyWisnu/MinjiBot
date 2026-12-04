import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile } from "@prisma/client";
import { EXCHANGE_MONEY_PER_POINT, WalletBankService } from "../src/services/member/walletBank.service";
import { InsufficientBankError, InsufficientMoneyError, InvalidAmountError } from "../src/types/memberEconomy";
import { buildMemberProfile } from "./helpers/factories";
import "../src/commands";

void test("WalletBankService: deposit, withdraw, transfer, and exchange are atomic and validated", async () => {
  const store = new Map<string, GroupMemberProfile>([
    [
      "u1",
      buildMemberProfile({
        id: "p1",
        userJid: "628111@s.whatsapp.net",
        moneyBalance: 10_000_000n,
        bankBalance: 2_000_000n,
        pointsBalance: 50,
        level: 30,
        messageCount: 50,
        createdAt: new Date("1969-12-01T00:00:00Z"),
      }),
    ],
    [
      "u2",
      buildMemberProfile({
        id: "p2",
        userJid: "628222@s.whatsapp.net",
        moneyBalance: 1_000_000n,
        bankBalance: 0n,
        level: 75,
        messageCount: 50,
        createdAt: new Date("1969-12-01T00:00:00Z"),
      }),
    ],
  ]);

  let treasuryBalance = 0n;
  const txRecords: unknown[] = [];
  const profileRepo = {
    findOrCreate: (_g: string, userJid: string) => {
      const found = userJid.includes("628111") ? store.get("u1") : store.get("u2");
      if (!found) throw new Error("not found");
      return Promise.resolve({ ...found });
    },
  };
  const txRepo = {
    create: (data: unknown) => {
      txRecords.push(data);
      return Promise.resolve(data);
    },
  };

  const db = {
    $transaction: <T>(fn: (tx: never) => Promise<T>) =>
      fn({
        tenantGroup: {
          findUnique: () => Promise.resolve({ treasuryBalance }),
          update: ({ data }: { data: { treasuryBalance: bigint } }) => {
            treasuryBalance = data.treasuryBalance;
            return Promise.resolve({ treasuryBalance });
          },
        },
        groupMemberProfile: {
          updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
            const key = args.where.id === "p1" ? "u1" : "u2";
            const prof = store.get(key);
            if (!prof) return Promise.resolve({ count: 0 });

            const moneyGuard = args.where.moneyBalance as { gte?: bigint } | undefined;
            if (moneyGuard?.gte !== undefined && prof.moneyBalance < moneyGuard.gte) {
              return Promise.resolve({ count: 0 });
            }
            const bankGuard = args.where.bankBalance as { gte?: bigint } | undefined;
            if (bankGuard?.gte !== undefined && prof.bankBalance < bankGuard.gte) {
              return Promise.resolve({ count: 0 });
            }

            const decMoney =
              (args.data.moneyBalance as { decrement?: bigint } | undefined)?.decrement ?? 0n;
            const incMoney =
              (args.data.moneyBalance as { increment?: bigint } | undefined)?.increment ?? 0n;
            const decBank =
              (args.data.bankBalance as { decrement?: bigint } | undefined)?.decrement ?? 0n;
            const incBank =
              (args.data.bankBalance as { increment?: bigint } | undefined)?.increment ?? 0n;
            const incPts =
              (args.data.pointsBalance as { increment?: number } | undefined)?.increment ?? 0;

            store.set(key, {
              ...prof,
              moneyBalance: prof.moneyBalance - decMoney + incMoney,
              bankBalance: prof.bankBalance - decBank + incBank,
              pointsBalance: prof.pointsBalance + incPts,
              ...("rpgState" in args.data
                ? { rpgState: args.data.rpgState as GroupMemberProfile["rpgState"] }
                : {}),
            });
            return Promise.resolve({ count: 1 });
          },
          findUniqueOrThrow: (args: { where: { id: string } }) => {
            const key = args.where.id === "p1" ? "u1" : "u2";
            const prof = store.get(key);
            if (!prof) throw new Error("Profile missing");
            return Promise.resolve({ ...prof });
          },
          update: (args: { where: { id: string }; data: Record<string, unknown> }) => {
            const key = args.where.id === "p1" ? "u1" : "u2";
            const prof = store.get(key);
            if (!prof) throw new Error("Profile missing");
            const incMoney =
              (args.data.moneyBalance as { increment?: bigint } | undefined)?.increment ?? 0n;
            const updated = {
              ...prof,
              moneyBalance: prof.moneyBalance + incMoney,
              ...("rpgState" in args.data
                ? { rpgState: args.data.rpgState as GroupMemberProfile["rpgState"] }
                : {}),
            };
            store.set(key, updated);
            return Promise.resolve({ ...updated });
          },
        },
      } as never),
  };

  const service = new WalletBankService(profileRepo, txRepo, db);

  const dep = await service.depositToBank("g@g.us", "628111@s.whatsapp.net", 4_000_000n);
  assert.equal(dep.moneyBalance, 6_000_000n);
  assert.equal(dep.bankBalance, 6_000_000n);

  const wdr = await service.withdrawFromBank("g@g.us", "628111@s.whatsapp.net", "all");
  assert.equal(wdr.amount, 6_000_000n);
  assert.equal(wdr.moneyBalance, 12_000_000n);
  assert.equal(wdr.bankBalance, 0n);

  await assert.rejects(
    () => service.withdrawFromBank("g@g.us", "628111@s.whatsapp.net", 500_000n),
    InsufficientBankError,
  );

  const tf = await service.transferMoney(
    "g@g.us",
    "628111@s.whatsapp.net",
    "628222@s.whatsapp.net",
    2_000_000n,
    new Date(),
    { recipientIsMember: true },
  );
  assert.equal(tf.senderMoneyBalance, 10_000_000n);
  assert.equal(tf.targetMoneyBalance, 2_900_000n);
  assert.equal(treasuryBalance, 100_000n);

  await assert.rejects(
    () =>
      service.transferMoney("g@g.us", "628111@s.whatsapp.net", "628111@s.whatsapp.net", 500_000n),
    InvalidAmountError,
  );

  // Exchange 10 poin (10 * 10rb = 100rb) agar cocok dengan saldo tersisa 10jt
  const ex = await service.exchangeMoneyToPoints("g@g.us", "628111@s.whatsapp.net", 10);
  assert.equal(ex.moneySpent, 10n * EXCHANGE_MONEY_PER_POINT);
  assert.equal(ex.pointsGained, 10);
  assert.equal(ex.pointsBalance, 60);
  assert.equal(ex.moneyBalance, 9_900_000n);

  await assert.rejects(
    () => service.exchangeMoneyToPoints("g@g.us", "628111@s.whatsapp.net", 999_999),
    InsufficientMoneyError,
  );

  assert.ok(txRecords.length >= 8);
});
