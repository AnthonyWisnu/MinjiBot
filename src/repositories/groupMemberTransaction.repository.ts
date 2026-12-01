import { MemberTransactionAsset, type GroupMemberTransaction, type MemberTransactionType, type Prisma } from "@prisma/client";

import { prisma, type PrismaTransactionClient } from "./prismaClient";

type Client = typeof prisma | PrismaTransactionClient;

export class GroupMemberTransactionRepository {
  constructor(private readonly client: Client = prisma) {}

  // Buat satu ledger entry. Selalu dipanggil di dalam Prisma transaction dari service layer.
  create(
    data: Prisma.GroupMemberTransactionUncheckedCreateInput,
    tx?: PrismaTransactionClient,
  ): Promise<GroupMemberTransaction> {
    const client = tx ?? this.client;

    return client.groupMemberTransaction.create({ data });
  }

  // Cek apakah idempotency key sudah pernah dipakai. Mengembalikan null jika belum ada.
  findByIdempotencyKey(key: string, tx?: PrismaTransactionClient): Promise<GroupMemberTransaction | null> {
    return (tx ?? this.client).groupMemberTransaction.findUnique({
      where: { idempotencyKey: key },
    });
  }

  // Ambil transaksi berdasarkan correlationId (untuk validasi siklus reserve/consume/refund).
  findByCorrelationId(
    correlationId: string,
    tx?: PrismaTransactionClient,
  ): Promise<GroupMemberTransaction[]> {
    const client = tx ?? this.client;
    return client.groupMemberTransaction.findMany({
      where: { correlationId },
    });
  }

  // Ambil riwayat transaksi terbaru untuk satu profil member.
  listByProfile(profileId: string, limit = 20): Promise<GroupMemberTransaction[]> {
    return this.client.groupMemberTransaction.findMany({
      where: { profileId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  }

  // Ambil transaksi uang/bank grup dalam jendela waktu tertentu - untuk .ekonomigrup
  listMoneyTransactionsSince(
    groupJid: string,
    since: Date,
  ): Promise<{ asset: MemberTransactionAsset; type: MemberTransactionType; amount: bigint }[]> {
    return this.client.groupMemberTransaction.findMany({
      where: {
        groupJid,
        asset: { in: [MemberTransactionAsset.MONEY, MemberTransactionAsset.BANK] },
        createdAt: { gte: since },
      },
      select: {
        asset: true,
        type: true,
        amount: true,
      },
    });
  }
}
