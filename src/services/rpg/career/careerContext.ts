import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { RpgExpansionService } from "../rpgExpansion.service";
import type { CareerProfileStore, CareerTxStore, CareerDb } from "./career.ports";

export abstract class CareerContext {
  constructor(
    protected readonly profileRepo: CareerProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: CareerTxStore = new GroupMemberTransactionRepository(),
    protected readonly expansionService: RpgExpansionService = new RpgExpansionService(),
    protected readonly db: CareerDb = prisma,
  ) {}
}
