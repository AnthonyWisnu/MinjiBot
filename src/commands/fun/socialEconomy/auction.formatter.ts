import { AUCTION_MIN_START } from "../../../services/fun/socialEconomy.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { tagOf } from "./socialEconomyContext";

export function formatAuctionHelp(): string {
  return [
    "╭─〔 BALAI LELANG GRUP 〕─╮",
    `│ Harga Awal Min : *${formatCompactRupiah(AUCTION_MIN_START)}*`,
    "╰────────────────────────╯",
    "",
    "*Perintah Lelang:*",
    "  ├ `.lelang buka <barang> | <harga>`",
    "  ├ `.bid <nominal>` — Ajukan tawaran",
    "  ├ `.lelang info` — Cek lelang aktif",
    "  ├ `.lelang tutup` — Selesaikan & bayar",
    "  └ `.lelang batal` — Batalkan lelang",
  ].join("\n");
}

export function formatAuctionOpened(itemName: string, sellerJid: string, startPrice: bigint): string {
  return [
    "*── [ LELANG DIBUKA! ] ──*",
    `Barang     : *${itemName}*`,
    `Penjual    : ${tagOf(sellerJid)}`,
    `Harga Awal : *${formatRupiah(startPrice)}*`,
    "",
    "Ajukan tawaran dengan *.bid <nominal>*!",
  ].join("\n");
}

export function formatAuctionInfo(session: {
  itemName: string;
  sellerJid: string;
  currentBid: bigint;
  highestBidderJid?: string | null;
}): { text: string; mentions: string[] } {
  const bidderLine = session.highestBidderJid
    ? `│ Penawar : ${tagOf(session.highestBidderJid)}`
    : "│ Penawar : _Belum ada_";
  const text = [
    "╭─〔 INFO LELANG AKTIF 〕─╮",
    `│ Barang  : *${session.itemName}*`,
    `│ Penjual : ${tagOf(session.sellerJid)}`,
    `│ Harga   : *${formatCompactRupiah(session.currentBid)}*`,
    bidderLine,
    "╰────────────────────────╯",
    "",
    "*Ikut Menawar:* `.bid <nominal>`",
  ].join("\n");
  const mentions = [
    session.sellerJid,
    ...(session.highestBidderJid ? [session.highestBidderJid] : []),
  ];
  return { text, mentions };
}

export function formatAuctionSold(
  itemName: string,
  winnerJid: string,
  sellerJid: string,
  currentBid: bigint,
): string {
  return [
    "*── [ LELANG TERJUAL! ] ──*",
    `Barang   : *${itemName}*`,
    `Pemenang : ${tagOf(winnerJid)}`,
    `Penjual  : ${tagOf(sellerJid)}`,
    `Harga    : *${formatRupiah(currentBid)}* (lunas otomatis!)`,
  ].join("\n");
}

export function formatNewBid(itemName: string, sender: string, currentBid: bigint): string {
  return [
    "*── [ TAWARAN BARU! ] ──*",
    `Barang  : *${itemName}*`,
    `Penawar : ${tagOf(sender)}`,
    `Nominal : *${formatRupiah(currentBid)}*`,
  ].join("\n");
}
