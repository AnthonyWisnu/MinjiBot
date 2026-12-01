import type { CommandDefinition } from "../../types/command";
import { handleMisi, handleKlaimMisi, handleAchievement } from "./expansion/progression";
import {
  handleProperti,
  handleBeliProperti,
  handleJualProperti,
  handlePanen,
} from "./expansion/propertyAndSalary";
import { handleGaji } from "./expansion/salary";
import { handleDeposito, handleCairDeposito } from "./expansion/deposito";
import {
  handleSaham,
  handleBeliSaham,
  handleJualSaham,
  handleDividenSaham,
} from "./expansion/market";
import { handlePortofolio, handleHargaKripto } from "./expansion/portfolioAndCrypto";
import { handleGachaKartu, handleKoleksi, handleTrade } from "./expansion/cardsAndTrade";
import { handleBuatKode, handleRedeem, handleListKode } from "./expansion/redeem";



export const rpgExpansionCommands: CommandDefinition[] = [
  { name: "misi", aliases: ["quest"], execute: handleMisi },
  { name: "klaimmisi", aliases: ["claimquest"], execute: handleKlaimMisi },
  { name: "achievement", aliases: ["lencana"], execute: handleAchievement },
  { name: "properti", aliases: ["property"], execute: handleProperti },
  { name: "beliproperti", aliases: ["buyproperti"], execute: handleBeliProperti },
  { name: "jualproperti", aliases: ["sellproperti"], execute: handleJualProperti },
  { name: "panen", aliases: ["collect"], execute: handlePanen },
  { name: "gaji", aliases: ["salary"], execute: handleGaji },
  { name: "deposito", aliases: ["depo"], execute: handleDeposito },
  { name: "cairdeposito", execute: handleCairDeposito },
  { name: "saham", aliases: ["stocks"], execute: handleSaham },
  { name: "belisaham", aliases: ["buysaham"], execute: handleBeliSaham },
  { name: "jualsaham", aliases: ["sellsaham"], execute: handleJualSaham },
  { name: "dividensaham", aliases: ["sahamdividen", "divstock"], execute: handleDividenSaham },
  { name: "portofolio", aliases: ["portfolio"], execute: handlePortofolio },
  { name: "hargakripto", aliases: ["cekcrypto"], execute: handleHargaKripto },
  { name: "gachakartu", aliases: ["pullcard"], execute: handleGachaKartu },
  { name: "koleksi", aliases: ["cards"], execute: handleKoleksi },
  { name: "trade", aliases: ["barter"], execute: handleTrade },
  { name: "buatkode", aliases: ["createcode"], execute: handleBuatKode },
  { name: "redeem", aliases: ["klaimkode"], execute: handleRedeem },
  { name: "listkode", execute: handleListKode },
];
