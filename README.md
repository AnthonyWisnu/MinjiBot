<div align="center">

# ⚡ MinjiBot V2

**Enterprise-Grade Multi-Tenant WhatsApp Bot Platform featuring Group-Rental Architecture, Persistent Dual-Currency Economy & Deep RPG Ecosystem, Optional OpenRouter Vision/AI, High-Throughput Media Engine, Baileys v7 Native Tools, and Authenticated Web QR Pairing.**

[![Node.js](https://img.shields.io/badge/Node.js-v20.11%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8%20Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Baileys](https://img.shields.io/badge/WhatsApp%20Engine-Baileys%20v7-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://github.com/WhiskeySockets/Baileys)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Prisma](https://img.shields.io/badge/ORM-Prisma%206.19-2D3748?style=for-the-badge&logo=prisma&logoColor=white)](https://www.prisma.io)
[![Commands](https://img.shields.io/badge/Commands-562%20Primary%20%7C%20910%20Triggers-7C3AED?style=for-the-badge&logo=probot&logoColor=white)](#-command-ecosystem-562-commands)
[![Test Suite](<https://img.shields.io/badge/Test%20Suite-583%20Passing%20(100%25)-brightgreen?style=for-the-badge&logo=node.js&logoColor=white>)]()
[![PM2](https://img.shields.io/badge/Process%20Manager-PM2-2B037A?style=for-the-badge&logo=pm2&logoColor=white)](https://pm2.keymetrics.io)
[![CI/CD](https://img.shields.io/badge/CI%2FCD-GitHub%20Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)](https://github.com/features/actions)

<p align="center">
  <a href="#-key-features">Key Features</a> •
  <a href="#-system-architecture">Architecture</a> •
  <a href="#-command-ecosystem-562-commands">Commands</a> •
  <a href="#-getting-started">Getting Started</a> •
  <a href="#-web-qr-pairing--production-deployment">Web QR & Deployment</a> •
  <a href="#-audit-remediation--verification">Audit & Quality</a>
</p>

</div>

---

## 🌟 Key Features

### 🏢 1. Multi-Tenant Group Rental & Identity Engine

- **Strict Tenant Isolation**: Every WhatsApp group is modeled as an independent `TenantGroup` with composite member identity `(groupJid, userJid)`—zero global premium clutter and zero balance leakage across groups.
- **Automated Rental Lifecycle**: Formal state machine (`PENDING` ➔ `ACTIVE` ➔ `EXPIRED` ➔ `BLOCKED` ➔ `REMOVED`) with automatic contract expiry enforcement and `TenantGuard` TTL caching.
- **Dual-JID (`@lid` & `@s.whatsapp.net`) Resolution**: `IdentityResolverService` unifies WhatsApp LID and phone JIDs across permissions, profiles, tagging, and economy transfers.
- **4-Tier Role Hierarchy**:
  - `SUPER_OWNER` (`SUPER_OWNER_JIDS`): Global operator bypass, tenant provisioning, quota/limit overrides.
  - `TENANT_OWNER`: Group renter with private-chat management (`TenantPrivateSession`), feature switches, admin assignment, and free heavy-feature usage (`skipLimit: true`) in owned groups.
  - `TENANT_ADMIN`: Explicitly appointed moderators (`.addtenantadmin`)—regular WhatsApp group admins must still be assigned as Tenant Admins to use bot admin controls.
  - `MEMBER`: Group members operating within their per-group economy profile.
- **SaaS Panel & Searchable Sub-Menus**:
  - `.panel` / `.tenantstatus`: Executive tenant dashboard showing contract dates (WIB), bot WhatsApp admin readiness, management roster, and module switches.
  - `.menu [kategori]`: Live WIB clock + host CPU/RAM telemetry header with role-adaptive dashboards and focused category pages (`ai`, `rpg`, `game`, `kasino`, `sosial`, `fun`, `anime`, `media`, `util`, `islami`, `info`, `grup`, `bisnis`, `all`).
  - `.carifitur <kata>`: Smart fuzzy & synonym search across all `562` registered primary commands (`910` total triggers including aliases).

### 💰 2. Persistent Group Economy, Banking & Wealth Governance

- **Multi-Asset Ledger (`GroupMemberTransaction`)**:
  - **Points & Limits**: Virtual utility credits and heavy-feature fuel protected by atomic Prisma `$transaction` **Reserve ➔ Execute ➔ Consume/Refund** settlement, correlation IDs, startup orphaned-reservation reconciliation, and `.buy`/`.buyall` (`100` Points per `1` Limit).
  - **Rupiah (Wallet + ATM Bank) & Exchange**: `.atm` / `.pull`, `.transfer` (level-scaled daily limit: `Rp 30M + Rp 1M × level`), `.tukar` (`Rp 50.000` per Point), `.giftpoint`, `.giftlimit`.
  - **XP & Rank Progression**: `Warrior` (0) ➔ `Elite` (1k) ➔ `Master` (5k) ➔ `Grandmaster` (15k) ➔ `Epic` (40k) ➔ `Legend` (100k) ➔ `Mythic` (250k+) with automated real-time group level-up broadcasts and optional time-boxed `.eventxp` multipliers.
- **Daily, Weekly & Monthly Rewards (WIB)**:
  - `.daily` / `.claim`: `50–150` Points, `100` XP, `Rp 900.000–Rp 2.100.000` (`+ Rp 180.000`/streak day up to 10-day streak), and `25%` chance of `+3` Bonus Limit, resetting at `00:00 WIB` with progressive Top-10 daily auto-wealth tax sweep (`0.15%–0.25%/day` over `Rp 2B`, capped at `Rp 250M/day`).
  - `.weekly`: `Rp 1.5M–3M`, `250–500` Points, `350` XP, `5` Limits (`7d` cooldown).
  - `.monthly`: `Rp 6M–12M`, `1.000–2.000` Points, `1.200` XP, `20` Limits (`30d` cooldown).
- **Profile 2.0 Glassmorphism Cards & Themes (`.profile`, `.temaprofil`)**:
  - Locally rendered `800×450` PNG cards via Sharp featuring circular avatar mask, rank badge, featured Pet badge (`PET LV.X`), custom purchasable title (`.beligelar`), win rate, streak, and `7` unlockable visual themes (_Midnight Glass_, _Sakura Blossom_, _Emerald Vault_, _Cyberpunk_, _Crimson_, _Gold_, _Celestial_).
- **Group Monetary Policy & Analytics**:
  - `.ekonomigrup`: Admin audit report covering total wallet/bank/deposito/clan supply, active member ratio, Top-3 wealth concentration, 24h net inflow/outflow, and group treasury (`TenantGroup.treasuryBalance`).
  - `.pajaktop` / `.pajak`: Progressive wealth taxation feeding the Group Treasury.
  - `.toprich`, `.toprank`, `.toppoint`, `.toplevel`, `.topstreak`, `.topmenang`, `.topdermawan`, `.topaktif`, and `.stats`.

### ⚔️ 3. Deep RPG, Pet Evolution Lv.50, World Boss & Empire Ecosystem

- **Jobs, Gathering, Crime & Cooldown Hub**: `.kerja`, `.ojek`, `.mulung`, `.nambang`, `.berburu`, `.mancing`, `.adventure`, `.nebang`, `.berkebon`, `.masak`, `.korupsi`, `.megakorupsi`, `.maling`, `.bansos`, `.duel`, `.serang`, `.dungeon`, with equipment crafting (`.craft`, `.upgrade`), tool durability & `.repair`, jail/UGD bailouts, and unified `.cooldown` tracking.
- **Pet Ecosystem & Evolution up to Lv. 50**:
  - `6` collectible species (`kucing`, `kyubi`, `centaur`, `griffin`, `naga`, `phonix`) via `.petshop` or `.telurpet` (`biasa`/`langka`/`mitos`).
  - `90m` `.ekspedisipet` zones (full Lv.50 scaling & Stage 3–5 Alchemy drops), batch feeding (`.feed <pet> [qty|all]`, `makananpet` `Rp 700.000`), batch leveling (`.ramuan <pet> [qty|all]`, `ramuanpet` `Rp 3.500.000`, `320` bottles total Lv.1–50), `.evolusi` up to Stage 5 & `MAX_PET_LEVEL = 50`, species combat/gathering/UGD perks, Set Resonance & gear `.enchant` up to Lv.30, `6` pet solo bosses (`.fightkucing`..`.fightphonix`) with fixed Evolved Naga/Phoenix phases, and `3` endgame solo bosses (`.fighttitan`, `.fightmonarch`, `.fightoverlord`).
- **World Boss Raids, Skill Tree, Farming & Bounty**:
  - Persistent group `.worldboss` raids (`.serangboss`, `.statusboss`, `.topdamage` with direct per-hit cash rewards & `Rp 45M–Rp 180M` defeat pools), 5-attribute Skill Tree (`str`, `agi`, `luk`, `int`, `cha`), multi-plot `.ladang` crop farming with dynamic 15-minute commodity pricing (`.pasarharga`, `.jualsemua`), `.blackmarket` buffs, `.racik` Lab Alkemis, and player `.bounty` hunting.
- **Stocks, Crypto, Properties, Career, Startup & Rebirth**:
  - Passive-income `.properti` real estate, `.deposito` (`Rp 5M–Rp 1B`, `0.5%/day` capped at 7 days), `11` IDX/market stocks (`.saham`, `.portofolio`), simulated 5-minute epoch crypto market (`.crypto market`: `BTC`, `ETH`, `SOL`, `DOGE`, `MINJI`) plus `.hargakripto` live CoinGecko market quotes, visual gacha cards (`.gachakartu`, `.koleksi`), `.trade` P2P barter, `.buatkode`/`.redeem`, Daily Quests (`.misi`) & Achievements.
  - `8` level-gated Careers (`.karir` from _Kurir_ Lv.1 to _Konglomerat_ Lv.60), Startups (`.buatstartup`, Lv.20+ gate), Pinjol loans & `3` Insurance tiers (`.asuransi`), `.prestige` / `.rebirth` (Lv.30+ gate, up to ★10 `+80%` permanent money & XP boost), `.sultancard` / `.flex`, and `.networth`.
- **Group Politics, Clans, Auction & Giveaways**:
  - Group Presidential Elections (`.pemilu`, `.daftarcalon`, `.coblos`, `.presiden`, `.bagianggaran`, `.kudeta`), persistent Clans (`GroupClan`: `.geng`, `.gengupgrade`, `.gengbuff`, `.gengwar`), P2P auctions (`.lelang`/`.bid`), `.danakaget`/`.poinkaget` envelopes with automated expiry refund, `.lotere`, `.jackpot`, `.balapkuda`, `.balapsiput`, `.aduayam`, `.tebakwarna`, `.sabungpet`, `.tokopoin`, `.sedekah`, and `.halloffame`.

### 🤖 4. Optional OpenRouter AI & Vision Suite

- Activated via `OPENROUTER_API_KEY` (default model `google/gemini-2.5-flash-lite`), protected by per-group daily quota (`AI_DAILY_QUOTA_PER_GROUP = 80`), `1` Limit per request (free for Owners), and `AI_COOLDOWN_MS = 45s`.
- **Chat, Vision & Utilities**: `.ai` / `.tanya` / `.gpt` / `.minji` (supports text and image analysis), `.simi`, `.ringkas` & `.tanyachat` powered by bounded in-memory `ChatMemoryInterceptor`, `.ocr` / `.jelaskanfoto`, `.roast`, `.puji`, `.pantunai`, `.cerpen`, `.curhat`, `.debat`, `.koding`, `.perbaiki`, `.summarize`, and `.ide`.

### 🚀 5. High-Throughput Media Engine, Sound Stickers & Creative Studio

- **Bounded Downloader Pipeline**: Configurable size ceiling (`MAX_DOWNLOAD_FILE_MB`, default `300` MB in schema / `.env.example`, tested up to `400` MB on VPS), bounded subprocess concurrency queue (`mediaQueueService`), strict SSRF/domain validation (`urlValidator`), and ephemeral temp file auto-cleanup.
- **Smart WhatsApp Delivery**: Videos `<= 100 MB` send as inline WhatsApp video players; larger videos send automatically as HD Document Videos (`video/mp4`).
- **8 Downloader Platforms + Audio/HD**:
  - `.tt` (TikTok watermark-free video max 70m, or up to 25 carousel photos + BGM), `.ig` (Instagram Reels/Posts/Carousels max 15 slides/Stories), `.yt` (Smart Adaptive 720p/480p AVC1+AAC up to 1h; YTM up to 90m), `.x` / `.twt` (up to 10 mixed items, 90m video), `.pin` (keyword search + HD media), `.fb` / `.facebook`, `.threads`, `.gitclone` (GitHub repo ZIP), `.play` (YouTube MP3 up to 90m), `.lirik`, and `.hd` (local Sharp Super-Clarity `mks2021` + `CLAHE` + `LAB` sharpen, `2560px` standard / `3840px` `.hd doc` 4K, MozJPEG 95 `4:4:4`).
- **Stickers, Sound Stickers, Quote Cards & Audio Effects**:
  - Branded stickers (`.s`, `.smeme`, `.brat`, `.ttp`, `.emojimix`, `.tahta`, `.carbon`, `.wm`, `.style`, `.resize`), **Sound Stickers** (`.sa` via `audioStickerCodec` embedding animated WebP + audio envelope), `.toimg`/`.gambar`, `.tovideo`, `.ptv`/`.videonote`, `.sw` group status, `.quote`, `.tweet` (parody-watermarked), `15` photo filters/memes (`.wanted`, `.jail`, `.rip`, `.triggered`, `.polaroid`, etc.), and `12` local FFmpeg audio effects (`.bass`, `.chipmunk`, `.slowed`, `.nightcore`, `.robot`, `.reverse`, `.fast`, `.deep`, `.earrape`, `.smooth`, `.tomp3`, `.tovn`).

### 🛡️ 6. Tenant Moderation, Anti-Raid & Baileys Native Group Tools

- **Tiered Warnings (`.warn`, `.unwarn`, `.warns`, `.resetwarn`, `.setwarn`)**: Progressive strike tracking with atomic auto-kick upon reaching threshold and immunity for Bot / Tenant Owner / Super Owner.
- **Anti-Raid Surge Lock (`.antiraid`, `.grup <buka|tutup>`)**: Sliding-window join surge detector (default `>= 4` joins within `10s`) that locks the group to announcement mode, revokes the invite link, and alerts admins.
- **Anti-Delete (`AntiDeleteService`)**: Volatile in-memory LRU cache (`500` entries max, `2 MB` per media, `64 MB` total RAM cap, `2h` TTL) that recovers revoked messages while strictly skipping View-Once (`viewOnceMessage*`) and admin moderation deletes.
- **Anti-Link, Anti-Spam, Reminders & Analytics**: Group invite link cleaner (`.antilink`), flood control modes (`.antispam`), `.hidetag`/`.tagall`, `.silent [hari]` sider detector, WIB scheduler (`.remind`), custom sticker shortcuts (`.setcmd`), attendance/polls/notes (`.mulaiabsen`, `.poll`, `.buatcatatan`), and Baileys v7 native actions (`.buatevent`, `.pinpesan`, `.pesansementara`, `.setppgrup`).

### 🎰 7. Mini Games, Social RP, Islami & Daily Utilities

- **Multiplayer & Interactive Games**: `.werewolf`/`.ww`, `.undercover`/`.uc`, `.sambungkata`, `.tictactoe`/`.ttt`, `.war`/`.attack`, `.family100`, `.katla`, `.bom`, `.kuis`, `.mtk`, `.tebakkata`, `.tebakemoji`, `.tebakangka`, `.caklontong`, plus `12` quick quizzes (`.susunkata`, `.tebakbendera`, `.tebaklagu`, `.benarsalah`, etc.) with swipe-to-reply support and anti-spam Rupiah/XP/Point rewards.
- **Casino Suite**: Educational Weighted-RNG `.slot` (`65% -> 35% -> 20%`, ALL-IN `6%`) plus `.blackjack`/`.bj`, `.hilow`, `.suit`, `.dadu`, `.koin`, `.roulette`, `.tebakdadu`, `.russian`, `.spin`/`.wheel`.
- **Social, Romance, Anime & Hiburan Lokal**: Group marriage (`.nikah`), `41` curated Anime/Game **NPC Romance** characters (`.cocoknpc`, `.tembaknpc`, `.kencan`, `.nikahnpc`, `.waifuku`), `.menfess` anonymous messaging, `38` SFW Anime Roleplay/Image commands (`.peluk`, `.kabedon`, `.gendong`, `.waifu`, `.husbando`, `.neko`, `.kitsune` via `nekos.best`), and `15` offline entertainment banks (`.pantun`, `.gombal`, `.darkjokes`, `.tebakreceh`, etc.).
- **Islami & 39+ Info/Utility Tools**: `10` Islami commands (`.alquran`, `.jadwalshalat`, `.asmaulhusna`, `.dzikir`, `.hadits`, `.kisahnabi`, etc.), live BMKG `.infogempa`, `.infocuaca`, `.kurs`, `.berita`, `.kbbi`, `.kamusen`, `.translate`, `.githubstalk`, `.npmsearch`, `.whois`, `.anime`/`.manga`/`.pokemon`, and `29` offline calculators/converters/encoders (`.bmi`, `.splitbill`, `.morse`, `.hash`, `.passgen`, `.uuid`, etc.).

---

## 🏗️ System Architecture

MinjiBot enforces a strict 3-tier layered architecture (**Commands ➔ Services ➔ Repositories**), keeping command handlers slim (argument parsing + response formatting) and isolating database atomicity (`prisma.$transaction`) inside repositories and domain services.

```mermaid
flowchart TD
    WA[WhatsApp Network] <--> |Baileys v7 WebSockets| BL[BotLifecycle & Event Subscribers]
    WEB[Web QR Pairing Portal<br/>qrWebServer] <--> |QR SVG & Session Reset| BL
    BL --> |Participants / Revoke| ES[antiRaid, welcome & antiDelete]
    BL --> |messages.upsert| MIP[9-Stage Priority Interceptor Pipeline]

    subgraph 9-Stage Modular Interceptor Pipeline
        MIP --> IP1["P5: TenantContextInterceptor (20s cache)"]
        IP1 --> IP2["P10: PendingTenantInterceptor"]
        IP2 --> IP3["P20: AntiDeleteInterceptor (LRU RAM)"]
        IP3 --> IP4["P35-38: ActivityTracker & ChatMemory"]
        IP4 --> IP5["P40-60: AFK, AntiLink & AntiSpam"]
        IP5 --> IP6["P70: InteractiveReplyInterceptor"]
    end

    subgraph Security & Access Guards
        IP6 --> |Command Dispatch| RG[RoleGuard + IdentityResolver]
        RG --> TG[TenantGuard]
        TG --> FG[FeatureGuard]
    end

    subgraph Application Services Layer
        FG --> CR[CommandRouter - 562 Primary Commands]
        CR --> AI["AI Suite (.ai, .ringkas, .ocr)"]
        CR --> DS["Media Pipeline (.tt, .yt, .ig, .x, .hd, .sa)"]
        CR --> RPG["RPG, Pets Lv.50, WorldBoss, Stocks & Politics"]
        CR --> GM["Games & Casino (.ww, .uc, .slot, .bj)"]
        CR --> MOD["Moderation & Baileys Native (.warn, .antiraid, .poll)"]
        CR --> UT["Islami, Anime RP, Info & 29+ Daily Utilities"]
    end

    subgraph Persistence & Delivery
        AI & RPG & GM & MOD --> PR[Repositories & Prisma ORM]
        PR <--> PG[(PostgreSQL - 15 Migrations)]
        DS --> SMW[Smart WhatsApp Delivery Engine]
        SMW -->|<= 100 MB Inline| WA
        SMW -->|> 100 MB Document| WA
    end
```

---

## 📋 Command Ecosystem (562 Commands)

All commands are browsable live inside WhatsApp using `.menu [kategori]` or searched instantly with `.carifitur <kata>`.

| Category               | Highlights & Representative Commands                                                                                                                                                                                                                                                                 | Cost / Access                |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| **Navigation & SaaS**  | `.menu [ai\|rpg\|game\|kasino\|sosial\|fun\|anime\|media\|util\|islami\|info\|grup\|bisnis\|all]`, `.carifitur`, `.panel`                                                                                                                                                                            | Free / Panel for Admin+      |
| **AI & Vision**        | `.ai`, `.tanya`, `.gpt`, `.minji`, `.simi`, `.ringkas`, `.tanyachat`, `.ocr`, `.jelaskanfoto`, `.roast`, `.puji`, `.koding`, `.ide`                                                                                                                                                                  | `1` Limit (Free for Owner)   |
| **Member Economy**     | `.profile`, `.temaprofil`, `.dompet`, `.daily`, `.weekly`, `.monthly`, `.atm`, `.pull`, `.transfer`, `.buy`, `.buyall`, `.tukar`, `.top*`                                                                                                                                                            | Free / Virtual Balances      |
| **RPG, Pets & Raid**   | `.kerja`, `.adventure`, `.kandang`, `.telurpet`, `.ekspedisipet`, `.feed`, `.ramuan`, `.evolusi`, `.enchant`, `.racik`, `.fight`, `.fightkucing`..`.fightphonix`, `.fighttitan`, `.fightmonarch`, `.fightoverlord`, `.dungeon`, `.worldboss`, `.serangboss`, `.skill`, `.ladang`, `.blackmarket`, `.bounty`, `.cooldown`                                                               | Free / RPG Energy & Cooldown |
| **Business & Empire**  | `.misi`, `.achievement`, `.properti`, `.deposito`, `.saham`, `.crypto market`, `.hargakripto`, `.gachakartu`, `.trade`, `.redeem`, `.karir`, `.startup`, `.pinjam`, `.asuransi`, `.prestige`, `.rebirth`, `.flex`, `.networth`                                                                       | Virtual Rupiah               |
| **Politics & Arena**   | `.pemilu`, `.daftarcalon`, `.coblos`, `.presiden`, `.kudeta`, `.geng`, `.gengwar`, `.lelang`, `.danakaget`, `.poinkaget`, `.lotere`, `.jackpot`, `.balapkuda`, `.sabungpet`, `.tokopoin`, `.halloffame`, `.ekonomigrup`, `.pajaktop`, `.eventxp`                                                     | Free / Virtual Bet / Admin   |
| **Media & Download**   | `.tt`, `.ig`, `.yt`, `.x` (`.twt`), `.pin`, `.facebook` (`.fb`), `.threads`, `.gitclone`, `.play`, `.lirik`, `.hd [doc]`                                                                                                                                                                             | `1` Limit (Free for Owner)   |
| **Creative & Audio**   | `.s`, `.sa` (sound sticker), `.smeme`, `.brat`, `.ttp`, `.emojimix`, `.tahta`, `.carbon`, `.wm`, `.toimg`, `.tovideo`, `.ptv`, `.sw`, `.quote`, `.tweet`, `15` photo memes (`.wanted`, `.jail`, etc.), `12` audio effects (`.bass`, `.nightcore`, `.tovn`, etc.)                                     | Free                         |
| **Games & Casino**     | `.kuis`, `.family100`, `.mtk`, `.katla`, `.bom`, `.slot`, `.tictactoe`, `.werewolf`, `.undercover`, `.sambungkata`, `.war`, `12` quick quizzes (`.tebakbendera`, `.tebaklagu`, etc.), `.blackjack`, `.hilow`, `.suit`, `.roulette`, `.russian`, `.spin`                                              | Free / Points / Rupiah       |
| **Social & Anime**     | `.nikah`, `.tembak`, `.cocoknpc`, `.tembaknpc`, `.kencan`, `.nikahnpc`, `.waifuku`, `.menfess`, `38` anime RP/cards (`.peluk`, `.kabedon`, `.waifu`, `.neko`), `15` local fun banks (`.pantun`, `.jokes`, `.darkjokes`), `.cekkhodam`                                                                | Free                         |
| **Islami & Info**      | `.alquran`, `.jadwalshalat`, `.asmaulhusna`, `.ayatkursi`, `.dzikir`, `.hadits`, `.kisahnabi`, `.infogempa`, `.infocuaca`, `.translate`, `.kbbi`, `.wikipedia`, `.githubstalk`, `.npmsearch`, `.whois`, `.anime`, `.manga`, `.pokemon`, `.cekip`                                                     | Free                         |
| **Daily Utilities**    | `.kurs`, `.berita`, `.kamusen`, `.hitungumur`, `.bmi`, `.diskon`, `.splitbill`, `.tim`, `.countdown`, `.jamdunia`, `.konversi`, `.morse`, `.biner`, `.base64enc`, `.hash`, `.passgen`, `.uuid`, `.color`                                                                                             | Free                         |
| **Group & Moderation** | `.warn`, `.unwarn`, `.warns`, `.resetwarn`, `.setwarn`, `.antiraid`, `.antidelete`, `.antilink`, `.antispam`, `.welcome`, `.goodbye`, `.grup`, `.hidetag`, `.tagall`, `.silent`, `.kick`, `.promote`, `.demote`, `.del`, `.poll`, `.buatevent`, `.pinpesan`, `.pesansementara`, `.setcmd`, `.remind` | Tenant Admin / Owner         |
| **Super Owner**        | `.pendinggroup`, `.activatetenant`, `.listtenant`, `.tenantinfo`, `.extendtenant`, `.settenantexpire`, `.blocktenant`, `.unblocktenant`, `.removetenant`, `.purgetenant`, `.addlimitall`, `.addpoint`, `.addlimit`                                                                                   | Super Owner Only             |

---

## 🚀 Getting Started

### Prerequisites

- **Node.js**: `v20.11.0` or later (`package.json` `engines.node`)
- **PostgreSQL**: `v14.x` or `v16.x` (matches `postgres:16-alpine` in `docker-compose.yml`)
- **FFmpeg**: Installed in system `PATH` (or set `FFMPEG_PATH`; `ffmpeg-static` is also bundled)
- **yt-dlp**: Required for YouTube, Instagram, TikTok, Facebook, and X video extraction
- **gallery-dl**: Required for multi-photo carousels (Instagram, Pinterest, X/Twitter, Threads)

### Linux VPS System Packages (Ubuntu / Debian)

```bash
sudo apt update && sudo apt install -y ffmpeg python3 python3-pip fonts-liberation fonts-noto-color-emoji
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && sudo chmod a+rx /usr/local/bin/yt-dlp
sudo pip3 install --break-system-packages gallery-dl
```

### Installation

1. **Clone the repository & install dependencies**:

   ```bash
   git clone https://github.com/AnthonyWisnu/MinjiBot.git
   cd MinjiBot
   npm install
   ```

2. **Configure environment variables**:

   ```bash
   cp .env.example .env
   ```

   Key variables from `.env.example` / `src/config/env.ts`:

   ```ini
   NODE_ENV=development
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/minjibot?schema=public"
   COMMAND_PREFIX="."
   SUPER_OWNER_JIDS="6281234567890@s.whatsapp.net"
   SESSION_DIR="./sessions"
   TEMP_DIR="./tmp"
   LOG_LEVEL="info"
   BOT_BROWSER_NAME="MinjiBot"
   RECONNECT_INITIAL_MS=3000
   RECONNECT_MAX_MS=60000

   # Media & Downloader Configuration
   MAX_DOWNLOAD_FILE_MB=300
   MAX_TIKTOK_DURATION_SEC=4200
   MAX_INSTAGRAM_DURATION_SEC=4200
   MAX_YOUTUBE_DURATION_SEC=3600
   MAX_YOUTUBE_MUSIC_DURATION_SEC=5400
   MAX_TWITTER_DURATION_SEC=5400
   DOWNLOADER_BIN="yt-dlp"
   GALLERY_DL_BIN="gallery-dl"
   DOWNLOADER_TIMEOUT_MS=600000
   HD_MAX_INPUT_MB=10
   HD_AI_MAX_CONCURRENT_JOBS=2

   # Tenant, Reminder & Avatar
   TENANT_SESSION_TTL_DAYS=7
   REMINDER_POLL_MS=30000
   BOT_AVATAR_PATH="assets/minji.png"

   # Optional OpenRouter AI
   OPENROUTER_API_KEY=""
   OPENROUTER_MODEL="google/gemini-2.5-flash-lite"
   AI_DAILY_QUOTA_PER_GROUP=80

   # Optional Authenticated Web QR Pairing Portal
   QR_WEB_ENABLED=false
   QR_WEB_HOST="127.0.0.1"
   QR_WEB_PORT=3004
   QR_WEB_TOKEN=""
   ```

3. **Initialize Database & Run**:

   ```bash
   npm run prisma:generate
   npm run prisma:deploy

   # Development (hot watch via tsx)
   npm run dev

   # Production Build & Start
   npm run build
   npm start
   ```

### Docker Compose Deployment

The repository includes a multi-stage `Dockerfile` and `docker-compose.yml` running `postgres:16-alpine` alongside the bot container with persistent `./sessions` and `./tmp` mounts:

```bash
cp .env.example .env
# Edit .env with SUPER_OWNER_JIDS and desired tokens
docker compose up -d --build
```

---

## 🌐 Web QR Pairing & Production Deployment

### Authenticated Web QR Pairing Portal (`src/bot/qrWebServer.ts`)

When operating headless behind PM2 or a reverse proxy, set `QR_WEB_ENABLED=true` and `QR_WEB_TOKEN="<secret>"` in `.env` (binds safely to `127.0.0.1:3004` by default):

- Protected via `timingSafeEqual` SHA-256 token comparison (`?token=...`, `X-QR-Token`, or `Authorization: Bearer ...`), strict CSP, and `Cache-Control: no-store`.
- Serves an inline crisp SVG QR code with real-time connection state polling (`/api/qr`) and an interactive session reset/re-pair endpoint (`POST /api/reset-session`).
- Exposes an unauthenticated liveness check at `GET /health`.

### PM2 & GitHub Actions Self-Hosted Deployment

Production runs on Linux VPS with PM2 configured via `ecosystem.config.cjs` (`instances: 1`, `exec_mode: "fork"`, `max_memory_restart: "750M"`, `--max-old-space-size=640`, `kill_timeout: 10000` to flush `ActivityBuffer`, Baileys creds queue, and Prisma cleanly).

Continuous deployment is automated in `.github/workflows/deploy.yml` on every push to `main`:

```text
[git push origin main] ➔ [GitHub Actions Self-Hosted Runner (vps-minji)]
                                      │
[flock lock /tmp/minjibot_deploy.lock] ➔ [git fetch & reset --hard origin/main]
                                      │
[npm ci & prisma db push]             ➔ [nice -n 10 npm run build]
                                      │
[pm2 start ecosystem.config.cjs --update-env && pm2 save]
```

Manual PM2 setup on a fresh VPS:

```bash
npm run build
pm2 start ecosystem.config.cjs --update-env
pm2 save
```

---

## 🧪 Audit Remediation & Verification

MinjiBot completed a 5-phase architectural, security, performance, legal, and QA audit (`audit/REMEDIATION_PLAN.md` — 36 active findings resolved + 1 N/A):

- **Phase 1 — Security & Stability**: Strict domain & anti-DNS-rebinding SSRF checks, subprocess argument hardening (`runExternalProcess`), SVG/Sharp pixel & frame limits, and DM access isolation.
- **Phase 2 — Logic & Architecture**: Dual-JID (`@lid` / `@s.whatsapp.net`) resolution, atomic `$transaction` ledger guarantees, Sharp Super-Clarity `.hd` pipeline, and strict `Commands ➔ Services ➔ Repositories` layering.
- **Phase 3 — Performance & Resilience**: 9-stage pipeline with shared cached `TenantContext`, bounded media queues, `GroupMetadataCacheManager` stale fallback against WhatsApp `429` limits, serialized `saveCreds()`, and `ActivityBuffer` batching.
- **Phase 4 — Code Quality & Legal Compliance**: Zero-warning ESLint (`npm run lint`), MIT `LICENSE`, `PRIVACY.md`, parody-watermarked `.tweet`, and `.deletemydata` / `.purgetenant`.
- **Phase 5 — Automated Testing & Production Readiness**: Automated unit and integration test suite (**583/583 passing** across `85` test files) covering commands, economy, RPG, media, moderation, and lifecycle.

Verification commands:

```bash
npm run build     # Compile strict TypeScript in src/
npm run lint      # ESLint check across src/
npm test          # Run 583 tests across tests/**/*.test.ts
```

---

## ⚠️ Important Disclaimer (Unofficial WhatsApp API)

> [!WARNING]
> MinjiBot is unofficial software built on top of the reverse-engineered WhatsApp Multi-Device protocol via [`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys). It is **NOT** affiliated with, authorized, maintained, or endorsed by WhatsApp Inc., Meta Platforms Inc., or any of its subsidiaries.
>
> Automated usage of WhatsApp accounts carries inherent risks under Meta's Terms of Service. Abusive behaviors—including excessive mass mentions (`.tagall`), unsolicited direct messaging, and high-frequency command spam—may lead to temporary or permanent phone number bans. Always operate MinjiBot using a dedicated secondary number/SIM.

---

## 🔒 Privacy & Data Transparency

MinjiBot stores zero ordinary chat transcripts in PostgreSQL. Volatile message recovery (`.antidelete`) and AI group context (`.ringkas` / `.tanyachat`) reside strictly in bounded server RAM with automatic eviction, and View-Once messages are never bypassed or decrypted for forwarding. Members can erase all personal group data permanently via `.deletemydata`, and Super Owners can purge terminated tenants via `.purgetenant`. See [PRIVACY.md](PRIVACY.md) for full details.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

<div align="center">
  <sub>Engineered by <b>Anthony Wisnu</b>. Built for resilient, high-engagement WhatsApp communities.</sub>
</div>
