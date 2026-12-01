import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { defaultRandom, type RandomProvider } from "../../member/randomProvider";
import type { InfiniteProfileStore, InfiniteTxStore, InfiniteDb } from "./infinite.ports";

export abstract class InfiniteContext {
  constructor(
    protected readonly profileRepo: InfiniteProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: InfiniteTxStore = new GroupMemberTransactionRepository(),
    protected readonly random: RandomProvider = defaultRandom,
    protected readonly db: InfiniteDb = prisma,
  ) {}
}
