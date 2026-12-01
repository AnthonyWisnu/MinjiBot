import { lockTenantOperation } from "../../../repositories/economyLocks.repository";
import { KeyedMutex } from "../../../utils/keyedMutex";
import {
  extractGroupEventStateObject,
  readGroupEventSection,
  writeGroupEventSection,
  writeGroupEventSectionInTx,
} from "../../group/groupEventState.store";
import { LOTTERY_BASE_SEED_POOL } from "./arena.constants";
import type { ArenaTx } from "./arena.ports";
import type { GroupLotteryState } from "./arena.types";
import {
  parsePersistedLotterySection,
  serializePersistedLotterySection,
} from "./lottery.persistence";
import { GiveawayRefund } from "./giveawayRefund";

export abstract class LotteryState extends GiveawayRefund {
  private readonly lotteryMutex = new KeyedMutex();

  protected async hydrateLotteryState(groupJid: string): Promise<void> {
    await this.lotteryCache.hydrate(
      groupJid,
      () => readGroupEventSection(this.db.tenantGroup, groupJid, "lottery"),
      (raw) =>
        this.lotteries.set(
          groupJid,
          parsePersistedLotterySection(groupJid, raw) ?? newLottery(groupJid),
        ),
    );
  }

  protected transactLottery<T>(
    groupJid: string,
    update: (tx: ArenaTx, state: GroupLotteryState) => Promise<T>,
  ): Promise<T> {
    return this.lotteryMutex.run(groupJid, async () => {
      await this.hydrateLotteryState(groupJid);
      const committed = await this.db.$transaction(async (tx) => {
        const locked = await lockTenantOperation(tx, groupJid, "lottery");
        const raw = locked
          ? extractGroupEventStateObject(
              (await tx.tenantGroup?.findUnique({ where: { groupJid } }))?.groupEventState,
            ).lottery
          : serializePersistedLotterySection(this.lotteries.get(groupJid) ?? newLottery(groupJid));
        const state = parsePersistedLotterySection(groupJid, raw) ?? newLottery(groupJid);
        const result = await update(tx, state);
        const payload = serializePersistedLotterySection(state);
        const saved = await writeGroupEventSectionInTx(
          tx,
          tx.tenantGroup,
          groupJid,
          "lottery",
          payload,
        );
        if (locked && !saved) throw new Error("Penyimpanan ronde lotere gagal");
        return { result, state, saved, payload };
      });
      if (!committed.saved) {
        await writeGroupEventSection(this.db.tenantGroup, groupJid, "lottery", committed.payload);
      }
      this.lotteries.set(groupJid, committed.state);
      this.lotteryCache.remember(groupJid);
      return committed.result;
    });
  }
}

export function newLottery(groupJid: string): GroupLotteryState {
  return {
    groupJid,
    roundNumber: 1,
    jackpotPool: LOTTERY_BASE_SEED_POOL,
    tickets: [],
    lastWinningNumber: null,
    lastWinners: [],
    lastPayoutEach: 0n,
    lastOutcome: null,
    lastDrawnAt: 0,
    seedFunded: false,
  };
}
