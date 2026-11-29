# Artillery games and async turn-based PvP on mobile/web: lessons for "Smiles"

Scope: commercial performance and design of artillery games (Tank Stars, Bowmasters, Worms mobile, ShellShock Live, Pocket Tanks, GunBound/DDTank) and async PvP (Words With Friends, chess.com Daily, Golf Clash/Golf Rival, 8 Ball Pool, Draw Something), plus bots in matchmaking, notifications and short sessions. Research date: 2026-11-29. Most third-party revenue numbers are Sensor Tower/data.ai/AppMagic **estimates**. Data older than 2020 is marked **[pre-2020]**.

## 1. Which artillery games succeed commercially on mobile (2020–2026), how they monetize, what players praise and complain about

### Takeaway
The commercially relevant mobile artillery titles are casual F2P games from Playgendary (Bowmasters, Tank Stars). They earn mostly from ads plus small IAP (character/tank packs, crates), with **low revenue per user** and very high download volume. The Worms brand on mobile is premium ($5–6, no microtransactions) and publishes no sales numbers. "Worms Zone.io" (600M+ downloads) is a snake .io game, not artillery, so it is not a comparable. The most common player complaint in both Playgendary games is ad overload, followed by pay-to-win characters and weapons.

### Cited Findings
**Tank Stars (Playgendary)**
- Sensor Tower estimates, by store and month:
  - Google Play US, Feb 2021: ~3M downloads and ~$50K revenue.
  - App Store US, Sep 2021: ~300K downloads and ~$100K.
  - Google Play India, Nov 2023: ~3M downloads and ~$30K.
  - Recent "last month" snapshots: ~1M downloads and $40K (Android); ~90K downloads and $40K (iOS US).
  - Sources: [Sensor Tower Android US](https://sensortower.com/android/us/playgendary-limited/app/tank-stars/com.playgendary.tanks/), [Sensor Tower iOS US](https://sensortower.com/ios/us/playgendary-limited/app/tank-stars/1347123739/overview), [Sensor Tower IN](https://app.sensortower.com/overview/com.playgendary.tanks?country=IN).
  - The pattern is millions of installs a month but only tens of thousands of dollars in IAP, so ads carry the business.
- A review aggregator lists Tank Stars as "by CASUAL AZUR GAMES" with more than 2.15M reviews — [AppGrooves](https://appgrooves.com/app/tank-stars-by-playgendary-gmbh/negative). Sensor Tower still lists Playgendary as publisher. The ownership change is **unconfirmed**; the listings conflict.
- What players complain about: — [JustUseApp Tank Stars reviews](https://justuseapp.com/en/app/1347123739/tank-stars/reviews); [AppGrooves](https://appgrooves.com/app/tank-stars-by-playgendary-gmbh/negative)
  - Ads after nearly every match, sometimes mid-battle; "ad time ≈ gameplay time".
  - The win chest is locked behind an ad, and a black-screen ad freeze can lose the reward.
  - Paid tank packs, and crates that need payment, waiting or ads.

**Bowmasters (Playgendary, 2016)**
- **[pre-2020]** In Q3 2018 Bowmasters was ~25% of Playgendary's $16.5M quarterly gross, with +30% revenue QoQ despite being an older title. — [Sensor Tower blog](https://sensortower.com/blog/playgendary-revenue-q3-2018)
- **[pre-2020]** In 2018 Playgendary's whole catalogue had 318M downloads and more than $39M lifetime IAP. — [PocketGamer.biz](https://www.pocketgamer.biz/news/69329/playgendary-revenue-went-up-57-per-cent-during-q3-2018/)
- Recent Sensor Tower snapshots: ~400K downloads/$100K a month (iOS US) and ~2M downloads/$20K (Google Play). — [Sensor Tower iOS](https://app.sensortower.com/overview/1118431695?country=US), [Sensor Tower Android](https://app.sensortower.com/overview/com.playgendary.bowmasters?country=US)
- Publisher listings conflict: GameFAQs and Softonic list it under both Playgendary and Miniclip. — [GameFAQs](https://gamefaqs.gamespot.com/android/232637-bowmasters/data). No acquisition announcement was found.
- What players complain about: — [JustUseApp Bowmasters reviews](https://justuseapp.com/en/app/1118431695/bowmasters-multiplayer-games/reviews); [Google Play](https://play.google.com/store/apps/details?id=com.playgendary.bowmasters&hl=en_NZ&gl=CA)
  - Long, frequent ads, some with no close button; "50/50 ad to game time".
  - Ads required to claim items that should be free.
  - Pay-to-win characters that one-shot opponents.
  - The paid ad-removal option sometimes doesn't work.

**Worms on mobile (Team17)**
- Worms W.M.D Mobilize launched on iOS/Android on 11 Apr 2023 as a premium game at £4.99/$5.99/€5.99, with "no micro-transactions included". — [Team17](https://www.team17.com/worms-w-md-mobilize-out-now-on-apple-android/)
- Worms 2: Armageddon on Android costs $4.99 and shows ~1M+ downloads on Google Play (the listing may be dated). — [Google Play](https://play.google.com/store/apps/details?id=com.worms2armageddon.app&hl=en_GB)
- Steam ran a Worms 30th anniversary bundle (12 games, 21 DLC packs) in Nov 2025. — [Steam](https://store.steampowered.com/sale/worms30thanniversarysale)
- No Team17 mobile revenue or unit figures were found.

**Worms Zone.io (Azur Games)** is **not artillery**; it is a Slither.io-style snake game.
- 600M lifetime downloads by Azur's own figure — [Azur Games](https://azurgames.com/blog/3-000-000-000)
- 68M installs in 2024 — [MobileGamer.biz](https://mobilegamer.biz/the-top-mobile-game-downloads-of-2024/)
- It is relevant only as proof that the "Worms" word and cute worms pull downloads at hypercasual scale.

**ShellShock Live (kChamp Games, PC)**
- It came out in 2020 and succeeds the 2010–2012 Flash games. — [Wikipedia](https://en.wikipedia.org/wiki/ShellShock_Live)
- Steam gross revenue estimates conflict and are all modeled from review counts:
  - ~$8.8M from ~880K copies (range 590K–1.5M) — [gamestats.ai](https://gamestats.ai/steam-sales/326460-shellshock-live)
  - ~$14.2M — [steam-revenue-calculator](https://steam-revenue-calculator.com/app/326460/shellshock-live)
  - ~$5.6M — [games-stats](https://games-stats.com/steam/game/shellshock-live/)
- One tracker shows a 24h concurrent peak of ~2.5K. — [Datahumble](https://datahumble.com/shellshock-live-326460)
- Forum players credit Scorched Earth and Pocket Tanks as its lineage and say GunBound (2003) "is still populated". This is anecdotal. — [Steam forum](https://steamcommunity.com/app/326460/discussions/0/405694031552284856)

### Inferences
- The casual artillery F2P model (Playgendary) works at very high install volume with low ARPU, which suits an ad-funded hypercasual publisher. A small Telegram team cannot copy ad-heavy monetization without hurting retention; the reviews show ad saturation is the #1 complaint.
- For Smiles, ads should be rewarded and opt-in only, never forced between turns. Async duels already have natural gaps between turns, and a forced ad there would feel like a toll.
- Pay-to-win weapons and characters draw strong backlash in 1v1 skill games. The Golf Clash/Golf Rival precedent (section 3) shows stat-upgrade gacha can work commercially, but in artillery it reads as "one-shot by a paid character". Skins and loot boxes for cosmetics fit better.
- The premium Worms model shows the IP does not need F2P on mobile, but that path also gives no live-ops or social growth loop.

### Gaps
- No public lifetime revenue/download totals for Tank Stars or Bowmasters; ownership of both (Playgendary vs Azur/Miniclip) is unclear.
- No data found for DDTank (mobile/web, Tencent/7Road) or GunBound M revenue or player counts.
- No data for Pocket Tanks mobile sales, Angry Birds 2 artillery-style revenue, or Stick War: Legacy.
- No sales numbers for Worms W.M.D Mobilize or other Team17 mobile titles.

## 2. Which mechanics drive retention in artillery games and turn-based PvP

### Takeaway
The best-documented retention system in this neighborhood is the "Clash Royale clone" stack in Golf Clash: trophies plus timed chests plus card upgrades plus wagers. Two other parts carry it: week-long tournaments and the rematch button. Its successor Golf Rival won share mainly through faster matches, unlimited play (no wager gating), a denser live-ops calendar, piggy bank and pass products, and low-end device performance. No hard retention data was found for weapon variety, destructible terrain or replay sharing in artillery games specifically.

### Cited Findings
**Golf Clash (Playdemic, EA bought it for $1.4B in Sept 2021)**
- Commercial: ~$789M lifetime revenue and 64M downloads (data.ai, ~Mar 2023), which is ~$12 revenue per download. — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- Decline: revenue fell 59% from Jan 2019 to Jan 2023. Its golf-sim revenue share fell from ~92% (2018) to ~51% (2022). — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- Core loop: — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
  - Pay a coin wager to enter a PvP match; the winner doubles the coins.
  - Earn trophies and timed chests; upgrade clubs with coins.
  - Trophies unlock higher tours with bigger wagers.
  - Trophies are used for matchmaking, so early matches are about 50-50.
- Chests:
  - A free chest every 4 h; players open 4–5 chests per session, 3–6 cards each.
  - A "Skip All" option was added later because of chest-opening fatigue.
  - Source: [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- Wagers act as an energy limit. A losing streak costs coins, trophies and chests, and an empty balance blocks play.
  - A 50-50 win rate makes non-payers run out of coins after a set number of matches.
  - Source: [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- A 2019 teardown says chests drive return visits, and the "wager to play" design makes gold swing wildly, which creates more chances to monetize. — [Ted Lim teardown](https://tedglim.github.io/documents/Golf_Clash.pdf)
- A rematch option appears after a loss. — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- Live ops: — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
  - Golden Shot: one free entry, then paid entries; promoted several times a week.
  - Week-long tournaments in three rounds: qualifying Mon–Wed, opening Thu–Fri, weekend Sat–Sun. They are scored by fewest shots, which makes them asynchronous score-attack.
  - Nine-Hole Cup: 3 days.
- Top IAPs are cheap event entries: Golden Shot $0.99, a $4.99 offer and a $3.99 qualifier pack. — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- Ads are light: only rewarded ads in the shop's free-offers section, up to 200 coins per view, about $253K US ad revenue in a year. — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- **[pre-2020]** GDC 2018: Golf Clash is a "blue ocean" application of the Clash Royale system to a new audience. Small club count forced careful tuning of duplicate drops. Because opponents' choices don't affect yours, there is no shifting meta. — [Mobile Free To Play](https://mobilefreetoplay.com/gdc-2018-deconstructing-golf-clash-and-rules-of-survival/)
- Deconstructor of Fun (2021): Golf Clash revenue was −10% YoY while Golf Rival was +127%. Golf Clash then pivoted to a battle pass, deeper live ops and tournaments. — [Deconstructor of Fun](https://www.deconstructoroffun.com/blog/2021/1/26/2021-predictions-5-sports-games-race-into-a-billion-dollar-club)

**Golf Rival (StarLark, Zynga bought it for $525M in Oct 2021)** — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- Growth: revenue +594% from Jan 2019 to Jan 2023; golf-sim share from ~1.4% to ~28–30%; it passed Golf Clash in downloads.
- Design differences from Golf Clash:
  - No wagers, so unlimited matches.
  - No rematch button.
  - Slightly shorter animations, so faster matches.
  - Lower-fidelity graphics that run well on low-end devices and 3G/4G networks.
- Live ops:
  - Special Events: 2–3 days.
  - Star Challenge: week-long, with a $4.99 pass.
  - Arena tournaments: week-long.
  - Kingdom: month-long ranked PvP with ranks (Count, Marquis, Duke, King) and a Season Pass.
- Monetization:
  - Top IAPs: Piggy Bank ($2.99), Challenge Pass ($4.99), Arena bundles.
  - About 1.5× Golf Clash's US ad revenue, from ad-gated bonus cards on every chest.
- Players allege heavy bot use in PvP and tournaments; the Kingdom mode bans bots and replays.

**8 Ball Pool (Miniclip)**
- More than 1B downloads; Guinness record for "most downloaded mobile pool game" (Aug 2021). — [PocketGamer.biz](https://www.pocketgamer.biz/miniclip-exceeds-4-billion-downloads/)
- **[pre-2020]** Lifetime revenue was more than $417M by 2018 (Sensor Tower), with the US at 52%. — [Sensor Tower](https://sensortower.com/blog/8-ball-pool-revenue)
- Monthly IAP grew from ~$6M (2015) to ~$10M (2021) per AppMagic, a decade-long tail. — [Game World Observer](https://gameworldobserver.com/2021/12/23/from-flash-game-to-worlds-most-downloaded-pool-title-miniclips-sergio-varanda-on-lasting-success-of-8-ball-pool)
- Downloads have been "remarkably consistent for a decade" (2024 roundup). — [MobileGamer.biz](https://mobilegamer.biz/the-top-mobile-game-downloads-of-2024/)
- It began as a Flash/web game, the same web-to-mobile path as ShellShock Live. — [Game World Observer](https://gameworldobserver.com/2021/12/23/from-flash-game-to-worlds-most-downloaded-pool-title-miniclips-sergio-varanda-on-lasting-success-of-8-ball-pool)

### Inferences
- **Transferable stack for Smiles:**
  - League trophies decide matchmaking and unlock arenas or maps.
  - Free timed chests (e.g. every 4 h, capped) bring players back between turns.
  - Week-long tournaments in phases, built as async score-attack (e.g. "most damage in 3 shots" on a fixed map, like "Tower of the Day").
  - A rematch button after a loss.
  - Short 2–3-day events plus a season or month ladder with a pass.
- **Avoid hard wager gating as an energy system.** Golf Rival grew partly by removing it. A soft entry cost with a free fallback, or a "losing-streak shield", is safer.
- **Speed matters.** Golf Rival's shorter animations and low-end performance mattered for growth. That fits Telegram on cheap Android phones: fast load, skippable replays, low-fi assets.
- **Artillery has a meta Golf Clash lacks.** Opponents' choices do affect you (terrain destruction, positioning, weapon picks), so balancing weapon unlocks will matter more and pay-to-win weapons will hurt more.
- Replays and sharing epic shots are a natural viral surface for artillery. The Worms community culture of trick shots is well known, but no quantified retention data was found (see Gaps).

### Gaps
- No published D1/D7/D30 retention for Tank Stars, Bowmasters, Worms, Golf Clash or 8 Ball Pool.
- No quantitative evidence on how destructible terrain, weapon count or replay sharing affect retention in artillery games.
- No data found on clan features in artillery games (DDTank/GunBound guild systems not covered).

## 3. Async PvP mechanics: notifications, timeouts, multiple games, nudges, rematches, bots; reported numbers; why Draw Something collapsed

### Takeaway
Async PvP leaders let one player run many games at once, alert each turn with a push notification, give a generous turn timer with "vacation" protection, and keep short per-turn effort. Draw Something shows the failure mode: very fast viral growth, then a ~33% DAU drop within about a month in 2012. The causes cited are shallow content (word list exhausted), scaling and server bugs (lost moves, dropped games), and novelty fatigue.

### Cited Findings
**Words With Friends**
- Up to **40 simultaneous games**, with a push notification on each turn. — [Wikipedia](https://en.wikipedia.org/wiki/Words_with_Friends)
- The official site claims "over four million daily active players" (self-reported). — [wordswithfriends.com](https://wordswithfriends.com/)
- **[pre-2020]** In 2012 it had 8.6M DAU vs Draw Something's 10.8M (Facebook-connected users). — [TechCrunch](https://techcrunch.com/?p=521327)
- Zynga offers in-game and device-level notification settings. Its support account once recommended that users *disable* notifications to reduce them, evidence of notification fatigue or bugs (date and context unclear). — [Zynga help](https://zyngasupport.helpshift.com/hc/en/26-words-with-friends-classic/faq/20987-how-do-i-manage-my-notifications-settings/?l=hr); [X/@WordsWFriends](https://x.com/WordsWFriends/status/1955274099070017573)

**chess.com Daily (correspondence)**
- Players set minimum and maximum days per move and are not auto-matched outside those bounds. — [chess.com support](https://support.chess.com/en/articles/8588171-what-is-daily-chess)
- Vacation is global, pausing all Daily games at once; any move ends vacation. New accounts start with 7 days. — [chess.com support](https://support.chess.com/en/articles/8583943-how-does-vacation-work-how-much-time-do-i-get)
- From 1 Jan 2026: — [chess.com announcement](https://www.chess.com/news/view/announcing-new-vacation-time-system?page=4)
  - Non-premium: up to 15 days banked, +2 days/month.
  - Premium: up to 30 days, +3 days/month.
- Premium includes **auto-timeout protection**, which turns on vacation automatically so a timeout doesn't lose the game. This monetizes the async pain point directly. — [chess.com support](https://support.chess.com/en/articles/8583943-how-does-vacation-work-how-much-time-do-i-get)
- Daily tournaments run on days-per-move; some are "No Vacation". They are aimed at players "who prefer to play multiple slower-paced games at once". — [chess.com support](https://support.chess.com/en/articles/8609725-how-do-chess-com-daily-tournaments-work)

**Golf Clash / Golf Rival**
- Rematch after a loss in Golf Clash; no rematch in Golf Rival. — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- Tournaments are effectively async: you play the course and are ranked on score against everyone. — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)

**Draw Something (OMGPOP, then Zynga) [pre-2020, 2012]**
- Zynga bought OMGPOP in March 2012. The reported price varies: ~$180M in some outlets, ~$200–210M in others. — [AOL](https://www.aol.com/2012-05-02-draw-something-loses-5-million-players.html); [CBS](https://www.cbsnews.com/news/draw-something-sheds-4m-daily-users-in-the-past-month)
- DAU fell from a peak of ~14–15M to ~10M within about a month, down ~33%. These counts are Facebook-connected users only, so they understate the total. — [Shacknews](https://www.shacknews.com/article/73622/draw-something-daily-usage-drops-33-percent); [Android Central](https://www.androidcentral.com/draw-something-sees-daily-users-decline-5-million)
- Zynga's stock fell more than 38% after the acquisition. — [AOL](https://www.aol.com/2012-05-02-draw-something-loses-5-million-players.html)
- Theories for the drop: — [The Week](https://theweek.com/articles/475789/draw-somethings-disastrous-month-3-theories-behind-slump)
  - "Zyngafication" souring players.
  - Scaling and server problems, with dropped games and lost moves.
  - Shallow content: paid players had gone through all ~900 words.
- TechCrunch argued the decline mirrored normal hit-game curves and was overblown. — [TechCrunch](https://techcrunch.com/?p=545146)

### Inferences
- **Turn reliability is sacred in async.** Lost moves and dropped games were named in Draw Something's collapse. For Smiles this means:
  - Turn recording, upload and replay must never silently lose a move (relevant to the replay-fidelity bug currently being worked on).
  - Show an explicit "turn delivered" state.
- **Content depth beats the viral peak.** A drawing game ran out of words; an artillery game must rotate maps, weapons and modifiers ("affixes") so turn N+100 still feels fresh.
- **Parallel games are a core multiplier.** WWF allows 40 at once. Several open duels mean there is almost always "your turn" somewhere, which is the main "one more turn" engine of async play. Smiles should show a list of open duels with a clear "Your turn" badge and one-tap "next duel".
- **Timeout design:**
  - Give a generous per-turn window (hours to a day for casual play; consider shorter for "blitz" leagues).
  - Auto-forfeit after the timer, but soften it with banked vacation or "freeze" days.
  - A premium or cosmetic perk could offer timeout protection, as chess.com does. Smiles already has a "streak freeze" item, so the same pattern can be reused.
- **Rematch** right after a result reduces drop-off; Golf Clash includes it.

### Gaps
- No public data on WWF nudge cadence, turn-timeout length or auto-resign rules.
- No public retention figures for async-specific features (simultaneous games, rematch) from Zynga, Miniclip or chess.com.
- No details found on 8 Ball Pool's async modes or Clash Royale season mechanics in this pass.

## 4. Bots in matchmaking: disclosed vs hidden; player, ethical and regulatory reception

### Takeaway
Bot fill is common, but *hidden* bots are now a proven legal liability in real-money or skill-prize contexts:
- Papaya Gaming: $420M+ false-advertising verdict.
- AviaGames: $42.9M patent verdict with bot evidence, plus a pending consumer class action.

For non-money casual games the risk is mainly reputational: players see undisclosed bots as deception. Developers argue bots are essential and acceptable *if disclosed*.

### Cited Findings
- **Papaya Gaming (Solitaire Cash):** a federal jury found Papaya deceived consumers by using bots and awarded Skillz ~$420M; Papaya plans to appeal. — [Casino.org](https://www.casino.org/news/skillz-wins-420m-judgement-against-papaya-solitaire-cash-espn/); [Kelley Drye Ad Law Access](https://www.kelleydrye.com/viewpoints/blogs/ad-law-access/game-company-hit-with-420-million-false-advertising-verdict)
- **AviaGames:** — [PocketGamer.biz](https://www.pocketgamer.biz/jury-delivers-skillz-a-429-million-victory-in-aviagames-patent-lawsuit); [King & Spalding](https://www.kslaw.com/attachments/000/011/534/original/Litigators_of_the_Week_-_In_Mobile_Gaming_Showdown__a_Side-Battle_Over_%E2%80%98Bots%E2%80%99.pdf); [Casino.org](https://www.casino.org/news/skillz-awarded-43m-from-aviagames-juror-speaks/)
  - A 2024 jury awarded Skillz $42.9M for willful patent infringement.
  - Discovery surfaced evidence of company-controlled bots matched against real-money players, under the internal code words "Cucumbers" and "Guides".
  - The jury was not asked to rule on the bots, but a juror called the defendant "unethical".
- **AviaGames class action:** courts denied AviaGames' motion to compel arbitration, so the consumer suit alleging bots-as-players (RICO and fraud) proceeds. — [Bloomberg Law](https://news.bloomberglaw.com/litigation/aviagames-fails-to-get-arbitration-in-bots-as-players-lawsuit); [ClassAction.org](https://www.classaction.org/news/aviagames-hit-with-class-action-over-alleged-use-of-bots-in-online-skill-based-games)
- **Golf Rival:** players allege heavy bot use in PvP and tournaments. The month-long Kingdom ranked mode explicitly bans bots, a sign that players value a "humans only" guarantee for ranked play. — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)
- **Player sentiment:** an opinion piece argues hidden bots inflate players' sense of skill to keep them playing and calls it dishonest (Marvel Rivals; NetEase never acknowledged it). — [Yahoo/Opinion](https://currently.att.yahoo.com/att/games-try-sneak-bots-multiplayer-204726697.html)
  - Forum anecdotes describe bot matches after losing streaks and bot profiles with fake names. — [Steam community](https://steamcommunity.com/app/2767030/discussions/0/600766842748834040)
  - These are unverified anecdotes.
- **Developer view:** bots are essential for low-population and new-player matchmaking. The problem is poor implementation or hiding them; players who want to know should be able to find out. — [Jolly Good Apps blog](https://jollygoodapps.com/blog/bots-in-multiplayer-games-aren-t-cheating-they-re-essential)
- **Vendor survey:** a skill-game operator cites a 2025 survey that 71% of US gamers say bots are ruining multiplayer competition. The survey is unverified and the vendor has an interest. — [Atay Games](https://ataygames.com/blogs/real-human-opponents-not-bots)

### Inferences
- For Smiles (no cash prizes, but Telegram Stars purchases), hidden bots are probably legal but reputationally risky. They become legally risky if any prize with real value (Stars, TON, gifts) depends on beating "players" who are actually bots.
- Recommended policy:
  - Label bots (e.g. a "🤖" tag or "training opponent") or describe them honestly as AI rivals.
  - Use bots for first matches, quiet hours and quick fill.
  - Keep tournament and top-league prize ladders human-only, as Golf Rival's Kingdom does.
  - Don't let bot wins mint rating at the same rate as human wins.
- Smiles already has 12 bot accounts and bot substitution (tasks #27, #75). This conflicts with a "humans only" promise unless it is disclosed; worth auditing the UI.

### Gaps
- No regulator guidance (FTC, EU CPC, Russian law) on bot disclosure in non-gambling casual games was found.
- No quantitative data on the retention lift from bot-fill matchmaking.

## 5. Short-session design: match length, "one more turn" hooks, push and messenger reminders

### Takeaway
Hard data is thin. Vendor studies show games have the *lowest* push opt-in of any app category, and more daily pushes correlate with more opt-outs. Telegram Mini App games retain far worse than app-store games (D1 ~15–20%, D7 ~8–10%). Pacing, light assets and meaningful (not spammy) turn alerts matter even more there.

### Cited Findings
**Push notifications**
- Urban Airship Good Push Index **[pre-2020]**: games have the lowest average opt-in of any category at 35%. — [Airship](https://www.airship.com/?p=2600); [PocketGamer.biz](https://www.pocketgamer.biz/chart-of-the-week-why-getting-players-to-opt-in-to-game-push-notifications-matters/)
- Same study: 55% of opted-in users were retained in month 1, vs 29% of opted-out users. This is correlation only. — [PocketGamer.biz](https://www.pocketgamer.biz/chart-of-the-week-why-getting-players-to-opt-in-to-game-push-notifications-matters/)
- Pushwoosh: — [PocketGamer.biz/Pushwoosh](https://Www.pocketgamer.biz/news/78993/android-games-struggle-to-retain-players-states-pushwoosh-report/)
  - Android game apps opt in at 83.2% vs 29.98% on iOS.
  - No correlation was found between opt-in rate and D1 or D30 retention, which contradicts the Airship correlation.
- Google Play (≈2018) **[pre-2020]**: more daily notifications correlate with higher opt-out in games; prune low-interaction notification types. — [Google Play Dev on Medium](https://medium.com/googleplaydev/optimizing-notifications-in-games-5efd6ba89701)
- Tapjoy **[pre-2020]**: weekly-frequency pushes are opened most (single vendor claim). — [GamesBeat](https://gamesbeat.com/tapjoy-unveils-7-surprising-facts-about-who-opens-push-notifications/)

**Telegram Mini Apps**
- Average Telegram Mini App retention is ~15–20% on D1 and ~8–10% on D7, "much lower than traditional mobile games". — [Monetag](https://monetag.com/blog/telegram-mini-app-metrics/)
- Helika (end of 2024): Telegram game retention of ~5–20%, vs 20–30% traditional benchmarks; Telegram games struggled to earn revenue in Q4 2024. — [The Block](https://www.theblock.co/post/339563/telegram-games-had-trouble-earning-revenue-retaining-users-in-q4-report)
- Hamster Kombat fell from "300M users" (August 2024) to 41M by November, after its airdrop. — [The Block](https://www.theblock.co/post/339563/telegram-games-had-trouble-earning-revenue-retaining-users-in-q4-report)
  - The team says 300M was total players and peak MAU was 155M+.
  - This shows incentive-driven (airdrop) audiences churn.

**Match length**
- Golf Rival's faster per-match pacing (shorter animations) is cited as a growth factor; exact durations are not published. — [Naavik](https://naavik.co/deep-dives/the-turf-war-between-golf-clash-golf-rival/)

### Inferences
- **Notifications in Telegram are bot messages**, not OS push. They inherit the same fatigue dynamics, and a user can mute or block the bot permanently. Recommended rules:
  - Always send "Your turn vs X" (high-intent, user-caused).
  - Batch reminders: one digest with "3 duels waiting" instead of three messages.
  - At most one re-engagement nudge per day.
  - Send a last reminder before timeout ("2 h left before auto-loss").
  - Respect quiet hours.
  - Include the replay preview or GIF and a one-tap deep link back into the duel.
- **Target per-turn effort of about 30–90 s.** That covers watching the opponent's replay (skippable or 2× speed) plus aiming and shooting one turn. A full duel then spreads across a day, with 5–10 open duels for constant "your turn" availability. This is an inference from the WWF and chess.com patterns, not a measured benchmark.
- **"One more turn" hooks:**
  - "Next duel" right after sending a turn.
  - A chest timer.
  - "You were overtaken" in the league feed.
  - Daily tower or score-attack.
  - Streaks with freeze.
  - Rematch.
- **Don't buy airdrop-style audiences.** Hamster Kombat shows incentive-driven Telegram users vanish. Organic social loops (challenge a friend in chat, Stories, inline duel cards) produce stickier users.

### Gaps
- No published data on ideal match or turn length for messenger games specifically.
- No Telegram-specific data on bot-message reminder frequency vs churn or block rate.
- No verified D1/D30 cohorts for top Telegram games (Catizen self-reports ~34M total users and ~7M DAU, unverified; [Reown](https://reown.com/blog/top-telegram-mini-apps)).
