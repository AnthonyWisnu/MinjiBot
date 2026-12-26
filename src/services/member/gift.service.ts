import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import type { GroupMemberProfile } from "@prisma/client";

import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../repositories/prismaClient";
import {
  DuplicateOperationError,
  InsufficientPointsError,
  InsufficientLimitError,
  InvalidAmountError,
} from "../../types/memberEconomy";
import { normalizeUserJid } from "../../utils/jid";
import { lockMemberProfilesInTx } from "../rpg/economy/concurrencyLock.helper";
import { recordDailyGift, recordDailyGiftReceived } from "../rpg/economy/p2pDailyUsage";
import {
  assertActiveChatForP2pTransfer,
  assertEligibleForP2pEconomy,
  assertWealthTaxClearForP2p,
} from "../rpg/economy/p2pSecurity.guard";
import { TRANSFER_MIN_MESSAGES } from "./wallet/wallet.constants";
import { serializeRpgState } from "../rpg/rpgState";
import { generateCorrelationId, MAX_SAFE_ECONOMY_INT } from "./memberEconomy.service";

const SELF_TRANSFER_ERROR = "Tidak bisa mengirim ke diri sendiri.";
const BOT_TRANSFER_ERROR = "Tidak bisa mengirim ke bot.";
const NON_PARTICIPANT_ERROR = "Penerima bukan peserta grup ini.";

export interface GiftInput {
  groupJid: string;
  senderJid: string;
  senderAltJids?: readonly string[];
  recipientJid: string;
  amount: number;
  idempotencyKey?: string;
  now?: Date;
  /** Current participant JIDs from Baileys group metadata. */
  participantJids: readonly string[];
  botJid?: string;
  botJids?: Set<string> | readonly string[];
}

export interface GiftResult {
  amountSent: number;
  senderBalance: number;
  recipientBalance: number;
}

// Minimal interfaces for DI and testing.
interface GiftProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

interface GiftTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      correlationId?: string;
      idempotencyKey?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
  findByIdempotencyKey(key: string): Promise<object | null>;
}

interface GiftDb {
  $transaction<T>(fn: (tx: GiftTx) => Promise<T>): Promise<T>;
}

interface GiftTx {
  groupMemberProfile: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
  };
}

export class GiftService {
  constructor(
    private readonly profileRepo: GiftProfileStore = new GroupMemberProfileRepository(),
    private readonly txRepo: GiftTxStore = new GroupMemberTransactionRepository(),
    private readonly db: GiftDb = prisma,
  ) {}

  async giftPoints(input: GiftInput): Promise<GiftResult> {
    return this.transfer(input, MemberTransactionAsset.POINT, "pointsBalance");
  }

  async giftLimit(input: GiftInput): Promise<GiftResult> {
    return this.transfer(input, MemberTransactionAsset.LIMIT, "limitBalance");
  }

  private async transfer(
    input: GiftInput,
    asset: "POINT" | "LIMIT",
    balanceField: "pointsBalance" | "limitBalance",
  ): Promise<GiftResult> {
    const {
      groupJid,
      senderJid,
      senderAltJids = [],
      recipientJid,
      amount,
      idempotencyKey,
      now = new Date(),
      participantJids,
      botJid = "",
      botJids,
    } = input;

    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_SAFE_ECONOMY_INT) {
      throw new InvalidAmountError("Jumlah harus bilangan bulat positif.");
    }

    const normalizedSender = normalizeUserJid(senderJid);
    const normalizedRecipient = normalizeUserJid(recipientJid);
    const senderCandidates = [normalizedSender, ...senderAltJids.map((j) => normalizeUserJid(j))];

    if (senderCandidates.includes(normalizedRecipient)) {
      throw new InvalidAmountError(SELF_TRANSFER_ERROR);
    }

    const normalizedBot = normalizeUserJid(botJid);
    const botCandidateSet = new Set<string>();
    if (normalizedBot) {
      botCandidateSet.add(normalizedBot);
    }
    if (botJids) {
      for (const bj of botJids) {
        const nb = normalizeUserJid(bj);
        if (nb) botCandidateSet.add(nb);
      }
    }

    if (botCandidateSet.has(normalizedRecipient)) {
      throw new InvalidAmountError(BOT_TRANSFER_ERROR);
    }

    const normalizedParticipants = participantJids.map((jid) => normalizeUserJid(jid));
    if (!normalizedParticipants.includes(normalizedRecipient)) {
      throw new InvalidAmountError(NON_PARTICIPANT_ERROR);
    }

    // Check idempotency before entering transaction.
    if (idempotencyKey) {
      const existing = await this.txRepo.findByIdempotencyKey(idempotencyKey);
      if (existing) {
        throw new DuplicateOperationError("Transfer ini sudah pernah dilakukan.");
      }
    }

    const correlationId = generateCorrelationId();
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normalizedSender, normalizedRecipient);
      const senderProfile = await this.profileRepo.findOrCreate(groupJid, normalizedSender, tx);
      const recipientProfile = await this.profileRepo.findOrCreate(
        groupJid,
        normalizedRecipient,
        tx,
      );
      const state = assertEligibleForP2pEconomy(senderProfile, now.getTime());
      assertWealthTaxClearForP2p(state, "Akun pengirim");
      assertActiveChatForP2pTransfer(senderProfile, TRANSFER_MIN_MESSAGES, "Pengirim");

      const recipientState = assertEligibleForP2pEconomy(recipientProfile, now.getTime());
      assertWealthTaxClearForP2p(recipientState, "Akun penerima");
      assertActiveChatForP2pTransfer(recipientProfile, TRANSFER_MIN_MESSAGES, "Penerima");

      const dailyGiftOut = recordDailyGift(state.dailyGiftOut, asset, amount, now);
      const dailyGiftIn = recordDailyGiftReceived(recipientState.dailyGiftIn, asset, amount, now);
      const totalField = asset === "POINT" ? "totalPointsEarned" : "totalLimitsEarned";
      if (Math.max(recipientProfile[balanceField], recipientProfile[totalField]) + amount > MAX_SAFE_ECONOMY_INT) {
        throw new InvalidAmountError("Kredit akan melebihi batas saldo penerima.");
      }

      // Atomic debit with balance predicate.
      const debitResult = await tx.groupMemberProfile.updateMany({
        where: { id: senderProfile.id, [balanceField]: { gte: amount } },
        data: {
          [balanceField]: { decrement: amount },
          rpgState: serializeRpgState({ ...state, dailyGiftOut }),
        },
      });

      if (debitResult.count === 0) {
        if (asset === MemberTransactionAsset.POINT) {
          throw new InsufficientPointsError(
            `Poin tidak cukup untuk transfer. Butuh *${amount.toLocaleString("id-ID")} Poin*, saldomu saat ini *${senderProfile.pointsBalance.toLocaleString("id-ID")} Poin*.`,
          );
        }
        throw new InsufficientLimitError(
          `Limit tidak cukup untuk transfer. Butuh *${amount.toLocaleString("id-ID")} Limit*, saldomu saat ini *${senderProfile.limitBalance.toLocaleString("id-ID")} Limit*.`,
        );
      }

      // Credit recipient.
      const updatedRecipient = await tx.groupMemberProfile.update({
        where: { id: recipientProfile.id },
        data: {
          [balanceField]: { increment: amount },
          [totalField]: { increment: amount },
          rpgState: serializeRpgState({ ...recipientState, dailyGiftIn }),
        },
      });

      const updatedSender = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: senderProfile.id },
      });

      // Ledger: GIFT_SENT.
      await this.txRepo.create(
        {
          profileId: senderProfile.id,
          groupJid,
          userJid: normalizedSender,
          asset,
          type: MemberTransactionType.GIFT_SENT,
          amount: -amount,
          balanceBefore: senderProfile[balanceField],
          balanceAfter: updatedSender[balanceField],
          correlationId,
          idempotencyKey,
        },
        tx,
      );

      // Ledger: GIFT_RECEIVED.
      await this.txRepo.create(
        {
          profileId: recipientProfile.id,
          groupJid,
          userJid: normalizedRecipient,
          asset,
          type: MemberTransactionType.GIFT_RECEIVED,
          amount,
          balanceBefore: recipientProfile[balanceField],
          balanceAfter: updatedRecipient[balanceField],
          correlationId,
        },
        tx,
      );

      return {
        amountSent: amount,
        senderBalance: updatedSender[balanceField],
        recipientBalance: updatedRecipient[balanceField],
      };
    });
  }
}

export const giftService = new GiftService();
