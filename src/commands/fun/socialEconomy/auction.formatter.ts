import { AUCTION_MIN_START } from "../../../services/fun/socialEconomy.service";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader, uiQuickNav, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./socialEconomyContext";

export function formatAuctionHelp(): string {
  return [
    uiHeader("BALAI LELANG GRUP"),
    uiBoldField("Harga Awal Min", formatCompactRupiah(AUCTION_MIN_START)),
    "",
    uiSection("Perintah Lelang"),
    uiBullet("*.lelang buka <barang> | <harga>*"),
    uiBullet("*.bid <nominal>* · Ajukan tawaran"),
    uiBullet("*.lelang info* · Cek lelang aktif"),
    uiBullet("*.lelang tutup* · Selesaikan & bayar"),
    uiBullet("*.lelang batal* · Batalkan lelang"),
  ].join("\n");
}

export function formatAuctionOpened(itemName: string, sellerJid: string, startPrice: bigint): string {
  return [
    uiHeader("LELANG DIBUKA"),
    uiBoldField("Barang", itemName),
    uiField("Penjual", tagOf(sellerJid)),
    uiBoldField("Harga Awal", formatRupiah(startPrice)),
    "",
    uiQuickNav([".bid <nominal>"]),
  ].join("\n");
}

export function formatAuctionInfo(session: {
  itemName: string;
  sellerJid: string;
  currentBid: bigint;
  highestBidderJid?: string | null;
}): { text: string; mentions: string[] } {
  const bidderLine = session.highestBidderJid
    ? uiField("Penawar", tagOf(session.highestBidderJid))
    : uiField("Penawar", "_Belum ada_");
  const text = [
    uiHeader("INFO LELANG AKTIF"),
    uiBoldField("Barang", session.itemName),
    uiField("Penjual", tagOf(session.sellerJid)),
    uiBoldField("Harga", formatCompactRupiah(session.currentBid)),
    bidderLine,
    "",
    uiQuickNav([".bid <nominal>"]),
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
    uiHeader("LELANG TERJUAL"),
    uiBoldField("Barang", itemName),
    uiField("Pemenang", tagOf(winnerJid)),
    uiField("Penjual", tagOf(sellerJid)),
    uiField("Harga", `*${formatRupiah(currentBid)}* (lunas otomatis)`),
  ].join("\n");
}

export function formatNewBid(itemName: string, sender: string, currentBid: bigint): string {
  return [
    uiHeader("TAWARAN BARU"),
    uiBoldField("Barang", itemName),
    uiField("Penawar", tagOf(sender)),
    uiBoldField("Nominal", formatRupiah(currentBid)),
  ].join("\n");
}
