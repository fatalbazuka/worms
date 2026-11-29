# Retention and live-ops/metagame best practices for casual-competitive (PvP) mobile games, 2022–2026

Context for applicability notes: "Smiles" is a turn-based Worms-like artillery game in a Telegram Mini App, built by 1–2 devs, with a player base of hundreds to thousands. It already has async duels, ELO with 7 leagues, 2-week seasons (soft reset, rewards by league and place), daily tasks, day streaks (with a freeze), a level road, skins via loot boxes for coins, coin purchases via Telegram Stars, a tower campaign, a daily tower leaderboard, achievements and tournaments.

Baseline benchmarks, for scale:
- GameAnalytics 2026 report (calendar-2025 data): median D1 about 22%, D7 just under 4%, D30 under 1%. The top 10% of games reach about 40% D1, 12% D7 and 4% D30. Retention fell again in 2025, and the gap between the median and the top widened. The sample is described as 16K+ games with at least 1k MAU, though another write-up cites 11,600 — [GameDevReports summary of GameAnalytics 2026](https://gamedevreports.substack.com/p/gameanalytics-mobile-and-pc-game); [Gamigion summary](https://www.gamigion.com/2026-mobile-pc-gaming-benchmarks-report-by-gameanalytics/)
- GameAnalytics 2025 edition: median D1 about 25%, median D7 about 5% — [GameDevReports summary 2025](https://gamedevreports.substack.com/p/gameanalytics-mobile-gaming-benchmarks)
- Regional D30 medians: Oceania 1.39%, North America 1.18%, Europe 0.92% — [GameAnalytics 2026 PDF via InvestGame](https://investgame.net/wp-content/uploads/2026/01/2026-01-27-2026-mobile-pc-benchmarks_compressed.pdf)

## Battle pass / season pass: impact on retention and revenue, free vs premium, length, pitfalls

### Takeaway
A pass is near-universal among top grossers, and its revenue comes mostly from the upfront purchase. It works only when the game has spending depth and progression pressure. Clash Royale's first pass cannibalized other spending and revenue fell. Shorter passes of about one month or less beat long ones. Brawl Stars' 2023 comeback included making the pass shorter and paid-only, with more value for owners. I found no primary, quantified retention lift from adding a pass. Every number below is either prevalence or a case anecdote.

### Cited Findings
- Battle passes appear in roughly 60% of the top 20% of grossing mobile games, and the format fits many genres without changing core gameplay. The article is undated and may predate 2024 — [PocketGamer.biz on GameRefinery](https://www.pocketgamer.biz/news/78958/gamerefinery-battle-pass-implementation-in-top-grossing-mobile-games/)
- Battle passes went from "a couple percent" to 21% of the US iOS top-100 grossing games within one year, in an early wave around 2019–2020. The single-purchase passes in the sample cost $4.99 per season (CoC, Clash Royale, Gardenscapes) or $9.99 (Idle Miner), and each runs one month. Clash Royale's pass had 35 tiers — [GameAnalytics blog (GameRefinery data)](https://www.gameanalytics.com/blog/battle-passes-mobile-gaming)
- Deconstructor of Fun (June 2022) on typical parameters and design:
  - Typical mobile pass price is $5–15. Passes give 10–20x their price in reward value. The standard length is one month: casual and consumable-based games skew shorter, midcore and cosmetic games longer.
  - Most pass revenue comes from the upfront purchase, not tier skips.
  - Recommendation: price slightly below the short-term revenue-maximizing point, because frequent cheaper purchases add up to more over time.
  - Model how fast the pass accelerates progression. If non-payers progress too fast, they have no reason to convert.
  - Shorter passes are better when content quality holds, because buyers are most engaged early in the cycle. Long passes delay repurchase and alienate players who miss the engagement window.
  - Add looping or post-final rewards for highly engaged players.
  - Conversion levers: pass XP boosts, pass-exclusive tasks, instant exclusive rewards, premium-only final tiers, and pass-exclusive content inside live-ops events.
  - Pitfalls: FOMO frustrates late joiners, and grindy tasks or tight expiry windows cause burnout. Watch for cannibalization in ARPU, ARPPU, purchase distribution and resource inflation, and A/B test before full rollout. Don't test removing a pass on players who have already had it.
  - — [Deconstructor of Fun, "Battle Passes – Everything You Ought to Know"](https://deconstructoroffun.com/blog/2022/6/4/battle-passes-analysis)
- Clash Royale's revenue fell after its pass launched. Deconstructor of Fun attributes this to cannibalization in an economy with little new spending depth or progression pressure. Recovery came from adding an upgrade level and Magic Items. Clash of Clans' pass succeeded because it launched after the game added spending depth (a new Town Hall level) and progression pressure (Magic Items, leagues) — [Deconstructor of Fun](https://deconstructoroffun.com/blog/2022/6/4/battle-passes-analysis)
- In Brawl Stars the pass became the de facto progression system. It mixes time-limited daily quests with weekly permanent quests tied to specific Brawlers and modes, and quest rerolls are sold as a reason to buy premium — [Deconstructor of Fun](https://deconstructoroffun.com/blog/2022/6/4/battle-passes-analysis)
- Brawl Stars in November 2023: the pass became IAP-only, seasons were shortened, the exclusive brawler was removed, and XP for pass owners went up. Together with Starr Drops, Hypercharges and Mega Pig, the game went from June 2023 to February 2024 with revenue up 8.8x, DAU up 3.9x and MAU up 2.4x. The pass change is one of several factors and is not isolated — [mobilegamer.biz, Supercell explains Brawl Stars comeback](https://mobilegamer.biz/supercell-explains-brawl-stars-big-comeback-from-an-all-time-low-to-8-8x-revenue/)
- Multiple paid pass tiers: an analysis of 44 games by the vendor Gradient Universe claims Brawl Stars saw about +30% revenue after adopting the model. This is a vendor claim — [PocketGamer.biz](https://www.pocketgamer.biz/using-a-multiple-paid-pass-to-boost-player-choice-rewards-playtimes-and-revenue)
- Marvel Snap's Deadpool-themed pass (July 2024) produced a revenue spike of more than 300% on launch day. GameRefinery says this follows the same trajectory as previous pass launches, so monthly pass releases act as recurring revenue spikes — [Mobidictum on GameRefinery](https://mobidictum.com/gamerefinery-marvel-snap-revenue-soars-300-after-deadpool-event/)
- Pass conversion rates: I found no primary figure. Secondary pages cite 8–20% of actives buying a pass, versus 1–5% for individual IAPs. These pages look low-quality and are not traceable to a primary source — [MWM glossary](https://mwm.ai/glossary/battle-pass); [Voxbooster stats page](https://voxbooster.com/blog/battle-pass-statistics-2026/)
- Google Play (primary but qualitative): players who buy a premium battle pass often play more sessions than those who don't. This is correlation, not a causal effect — [Google Play Apps & Games](https://goo.gle/3htI67y)

### Inferences
- For Smiles, the "level road with rewards" is already a proto-pass. The cheapest version is a premium track priced in Stars on the existing road, reset per 2-week season. Deconstructor of Fun's data says casual and consumable games skew toward shorter passes, which fits Smiles' 2-week ELO season.
- The Clash Royale lesson applies directly. With only cosmetics and coins to sell, a premium pass will mostly cannibalize existing coin and Star purchases unless it adds new desirable items, such as pass-exclusive skins or emotes. The pass's value should be exclusive cosmetics, not coins, or it will inflate the economy.
- Pitfall for a tiny team: a pass creates a content obligation, with new exclusive rewards every season. With 2-week seasons that is about 26 reward sets a year. Consider a 4-week pass spanning two ELO seasons, or reuse and recolor assets.
- Brawl Stars' November 2023 changes (no power-affecting exclusives, more XP for owners) suggest keeping the pass cosmetic-only in a skill PvP game, so it is never pay-to-win.

### Gaps
- I found no primary source on retention (D7/D30) lift from adding a pass in a casual PvP game. Clash Royale Pass Royale's launch impact (2019) has no Sensor Tower figure I could find. Stumble Guys pass data was not found.
- I found no reliable data on free-versus-premium reward-value ratios or real conversion percentages from first-party sources.

## Leagues and seasons: Clash Royale, Brawl Stars, Duolingo-style ~30-player weekly leagues vs a global ladder

### Takeaway
Duolingo's weekly leagues are the best-documented case. Groups have 30 people, there are 10 tiers, promotion zones shrink at higher tiers, and players are matched by similar activity level. They produced +17% learning time, tripled the number of highly engaged learners, and gave statistically significant D1/D7 gains (exact figures not published). The key design insight is local competition among similar peers, so everyone has a reachable goal. A global ladder offers that only to the top.

### Cited Findings
- Duolingo leaderboards produced:
  - +17% overall learning time.
  - Three times as many highly engaged learners (1+ hour/day, 5 days/week).
  - D1 and D7 improvements "materially and with statistical significance", with no figures given.
  - Design: users are matched with others who had similar engagement the previous week, are opted in automatically, and can reach the top of the first league through regular study. The idea was inspired by FarmVille 2-style leagues.
  - — [Lenny's Newsletter, Jorge Mazal "How Duolingo reignited user growth"](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)
- Duolingo league structure per the Deconstructor of Fun teardown:
  - 30 users per weekly board.
  - 10 tiers: Bronze, Silver, Gold, Sapphire, Ruby, Emerald, Amethyst, Pearl, Obsidian, Diamond.
  - Monday–Sunday cycles. You can move only one tier per week, up or down.
  - Promotion counts fall by tier: Bronze 20 of 30 (67%), Silver 15 (50%), Gold 10 (33%), Sapphire through Pearl 7 (23%), Obsidian 5 (17%), Diamond 0.
  - The page title claims "+25% lesson completion", but the body gives no source for it, so treat it as unverified.
  - — [Deconstructor of Fun Duolingo teardown: Leagues](https://duolingo.deconstructoroffun.com/mechanics/leagues)
- Duolingo's growth math: over four years the current-user retention rate (CURR) rose 21%, which means daily churn among the best users fell by more than 40%. In their growth-model simulation, a change in CURR had about 5x the DAU impact of the next-best lever. Overall DAU grew 4.5x over four years. By comparison, the referral program added only +3% new users — [Lenny's Newsletter](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)
- Duolingo warns about gaming the metric: optimizing leagues for XP led to shortcut behaviour, so XP was rebalanced to reward real learning. A test of shorter lessons hurt time spent learning — [Duolingo blog, leagues/leaderboards](https://blog.duolingo.com/duolingo-leagues-leaderboards/); [Duolingo blog, time spent learning well](https://blog.duolingo.com/time-spent-learning-well)
- Academic qualitative case study: gamification such as leagues can lead to "misuse", where learners farm XP instead of learning — [arXiv 2203.16175](https://arxiv.org/pdf/2203.16175)
- Naavik on PvP ranked design:
  - Show simplified ranks rather than raw rating, because raw rating invites confusion and manipulation.
  - Use seasonal resets carefully. Adding them late can upset long-tenured players.
  - Monitor promotion requirements: lowering them or raising rewards can increase motivation.
  - Track win/loss ratio against retention per rank.
  - Glicko-2 or TrueSkill 2 are off-the-shelf options.
  - — [Naavik, Guide to matchmaking](https://naavik.co/digest/guide-to-matchmaking/)
- Brawl Stars placed Starr Drops (random rewards) inside ranked as well as social and live-ops areas during its 2023 recovery. Rewards attached to ranked play were part of the D30 recovery — [mobilegamer.biz](https://mobilegamer.biz/supercell-explains-brawl-stars-big-comeback-from-an-all-time-low-to-8-8x-revenue/)

### Inferences
- With only hundreds to thousands of players, a global ELO ladder gives about 95% of players no visible chance of a podium. A Duolingo-style layer of ~30-player groups, re-bucketed weekly by recent activity or league, gives everyone a winnable race. It is cheap to build: a cron job, a group table and a ranking metric. The metric can be "season points" earned per duel or tower run, independent of ELO, so it rewards activity rather than skill. This separates "skill rank" (ELO leagues) from "effort rank" (weekly group), as Duolingo does with XP.
- With a small base, a group size of 30 may be too big when daily actives are around 100. Use groups of 10–20, or fill with existing bot accounts (Smiles already has 12 bot players). Make promotion generous at low tiers (as in Duolingo's 67% at Bronze) so newcomers succeed early.
- 2-week seasons plus weekly groups give two overlapping cadences. That is fine, but rewards should be clearly attributed so players aren't confused.

### Gaps
- No published numbers on how Clash Royale or Brawl Stars ranked seasons affect retention. No controlled comparison of grouped leagues versus a global ladder in a PvP game; the Duolingo evidence is from an education app.

## Streaks and daily rewards: Duolingo data, streak freezes, what works

### Takeaway
Duolingo has run 600+ streak experiments, and its results are the strongest public evidence that streak mechanics measurably move retention. The biggest wins came from making the streak easy to keep (one lesson a day, separated from the daily goal), from protection items (Freeze, Weekend Amulet) and from commitment devices (Streak Wager, +14% D7). A streak freeze alone gave a small but positive DAU effect.

### Cited Findings
- Equipping up to two Streak Freezes at a time raised daily active learners by +0.38%. The streak-extension animation raised the chance a new learner was still active 7 days later by +1.7%. Learners who reach a 7-day streak are 3.6x more likely to complete their course. Over 6 million users are on a 7+ day streak — [Duolingo blog, How the streak builds habit](https://blog.duolingo.com/how-duolingo-streak-builds-habit)
- Separating the streak from the daily goal (one lesson extends the streak):
  - D14 retention +3.3%.
  - Daily active learners +1%.
  - Share of daily learners on a streak +10.5% within 20 days.
  - Share of new learners on a streak +19%.
  - Share of daily learners on a 7+ day streak up by more than 40%.
  - A year later, just over half of daily learners had a 7+ day streak, up from about a third.
  - Learners on a 7-day streak are 2.4x more likely to return the next day.
  - Trade-off: fewer learners hit their daily goals.
  - — [Duolingo blog, Improving the streak](https://blog.duolingo.com/improving-the-streak)
- Streak Wager: spend in-game currency to bet on keeping a 7-day streak; success doubles the stake. It gave significant D1, D7 and D14 gains, with the largest at D7: +14%. Weekend Amulet: an item sold on Fridays that protects the streak over the weekend, when DAU drops 5–10%. It made learners 4% more likely to return a week later and 5% less likely to lose their streak — [Duolingo blog, How streaks keep learners committed](https://blog.duolingo.com/how-streaks-keep-duolingo-learners-committed-to-their-language-goals)
- The share of DAU with a 7+ day streak rose almost 3x, to more than half of DAU. Users who reach a 10-day streak have substantially lower drop-off (no figure given). Streak freeze changes were among the "substantial" retention improvements, again without a figure — [Lenny's Newsletter](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)
- Lessons from 600+ streak experiments:
  - Streaks can't compensate for a weak product.
  - Copy matters: "commit to my goal" beat "continue".
  - Tying streaks to XP confused users; one lesson a day worked better.
  - Letting users choose a streak goal increased ownership.
  - The first 7 days are the most fragile period.
  - — [Lenny's Newsletter, Behind the product: Duolingo streaks](https://www.lennysnewsletter.com/p/behind-the-product-duolingo-streaks)
- Duolingo's notification volume could not be increased without strong justification and CEO approval, because notification fatigue is treated as a scarce resource — [Lenny's Newsletter](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)

### Inferences
- Smiles already has streaks and a freeze purchasable with coins. Low-cost upgrades with evidence behind them:
  1. Make the streak condition minimal: one duel turn or one tower attempt, not finishing daily tasks.
  2. Allow up to 2 equipped freezes.
  3. Add a "streak wager" coin bet (7 days, double payout). It is both a retention and a coin-sink mechanic.
  4. Add a weekend shield.
  5. Celebrate streak milestones, especially days 3, 7 and 10.
- A Telegram bot message as a streak-saver reminder is the analogue of push. Keep volume low (Duolingo gates it strictly) and send at most one streak reminder per day.
- These Duolingo lifts are relative percentages on a huge base. On hundreds of players, A/B tests will be underpowered, so ship best practices rather than test them.

### Gaps
- Duolingo has not published a standalone Streak Freeze retention lift (beyond +0.38% DAU for 2 equipped) or Streak Repair / Earn Back numbers. No game-specific (PvP) streak data was found.
- No data on daily login calendars (7-day reward calendars) versus streaks in PvP games.

## Clans/teams/guilds and friend systems in small PvP games; minimal viable clan

### Takeaway
Industry consensus is that clans improve retention and revenue, but I found no published quantitative lift. Naavik says clans are high-cost, late-game features. Chat alone has negligible KPI impact; clans need a progression vector, a return trigger and a social obligation. They are risky for small teams.

### Cited Findings
- Naavik's view of clans:
  - Clans (~50 players) "often provide numerous benefits from a revenue and retention perspective", but they are high development cost and raise CCU and server cost.
  - They are a "late-game feature" to build after the core loop is mastered, and are risky for small teams because they "burn runway".
  - Without clan level, events and chat, a clan "will likely result in a negligible KPI impact". A clan with only basic chat wastes development resources.
  - The three levers are progression vectors (clan level), return triggers (daily donation limits) and social obligation (donations, gifting, clan challenges, co-op and PvP events).
  - Validate in small increments. Clash Royale built its clan features up step by step.
  - — [Naavik, Building clan features](https://naavik.co/f2p-mobile/building-clan-features/)
- In October 2023 Brawl Stars replaced Club League and Quests with Mega Pig: easier group entry, fewer matches needed, and accumulated rewards. The change helped D30 retention. The lesson is that lowering clan-activity friction helped — [mobilegamer.biz](https://mobilegamer.biz/supercell-explains-brawl-stars-big-comeback-from-an-all-time-low-to-8-8x-revenue/)
- Clash of Clans analysis: clans amplify retention, but negative social experiences such as repeated failure in clan wars increase churn — [Clan dynamics, Clash of Clans analysis](https://ambranava.github.io/Projects/Appendices/Player-behaviour-engagement-and-marketing-insights-in-Clash-of-Clans/Clan-dynamics.html)
- Vendor analytics templates pose, without answering, whether 15–25 active members is the best guild size for D60 retention, and whether 35% or more of members churn within 14 days after a leader leaves. These are hypotheses, not data — [Bruin use cases](https://getbruin.com/use-cases/mobile-gaming/guild-size-optimal-range-for-retention/)

### Inferences
- In Telegram, the natural "clan" is the existing group chat. A minimal clan for Smiles could be a team bound to a Telegram group, with:
  - a collective weekly goal (like Mega Pig: sum of members' wins leads to a shared chest);
  - a team leaderboard;
  - the bot posting results into the group.
  This reuses Telegram's chat instead of building in-game chat, which avoids the "chat-only" failure Naavik describes.
- A friend system plus challenging a friend (already built via inline duels) is cheaper and probably more effective at this scale than full clans. With thousands of players, ~50-person clans would be mostly empty.

### Gaps
- No published quantitative retention lift for clan membership in any mobile game 2022–2026 was found, including Supercell. No data on friend-count versus retention for PvP games.

## Limited-time events and rotating modes: cadence and effect

### Takeaway
Live events are table stakes among top grossers: 90% run seasonal events, and event counts grew 35% between May 2023 and January 2025. Few games outside the top 100 do this, which suggests a correlation between event cadence and grossing. No causal retention numbers were found. Rotating modes and themed events typically bundle limited skins, event currency and event-only modes.

### Cited Findings
- Over 90% of the top-100 grossing iOS games use seasonal events — [PocketGamer.biz on GameRefinery](https://www.pocketgamer.biz/news/77590/90-percent-grossing-mobile-games-seasonal-events/); [GameRefinery seasonal events](https://www.gamerefinery.com/drive-up-your-revenues-with-seasonal-events/)
- Event volume in top F2P games rose 35% between May 2023 and January 2025, and midcore titles run more than 20 concurrent events on average. Over half of the US iOS Top Grossing 100 offer both recurring and non-recurring limited-time events, versus fewer than 25% of games outside the top 100. Successful events combine UI overhauls with new content: limited skins, themed currencies, special gacha, event-specific modes and minigames — [GameRefinery, in-game events trends](https://www.gamerefinery.com/in-game-events-market-trends/)
- Sensor Tower has a 2025 report on live-ops strategies of top grossers. I did not fetch its details — [Sensor Tower live ops 2025](https://sensortower.com/blog/top-grossing-mobile-games-live-ops-strategies-2025-report)
- Deconstructor of Fun recommended mid-season surprises, content drops and possible IP collaborations to re-engage lapsed Brawl Stars players, and suggested limited-time events with exclusive currency as a way to restore high-spender depth — [Deconstructor of Fun](https://www.deconstructoroffun.com/blog/why-removing-loot-boxes-in-brawlstars-failed)
- Supercell's lesson from the Brawl Stars recovery: big changes alone don't fix a game, and when retention momentum appears you should invest more in what's working — [mobilegamer.biz](https://mobilegamer.biz/supercell-explains-brawl-stars-big-comeback-from-an-all-time-low-to-8-8x-revenue/)

### Inferences
- For a 1–2 dev team, the cheapest event is a rule or modifier rotation on existing content. Smiles already has weapon sets, affixes (thunderstorm, gravity, meteors) and tower shapes. For example: a weekly "mode of the week" (sheep-only, low gravity, one-weapon) with its own mini-leaderboard and a cosmetic reward.
  - Cadence: one rotating weekend mode per week, plus a themed event per season (every 2 or 4 weeks). This is config-driven and needs no new art.
- Time-limited skins tied to events give direct-purchase monetization without extending loot boxes.

### Gaps
- No public A/B or causal data on event cadence versus D30 in small games. GameRefinery's figures are correlational, from top grossers only.

## Loot boxes vs direct purchase of cosmetics: regulation, sentiment, conversion, 2024–2026 trend

### Takeaway
The Brawl Stars experiment is the key case study. Removing paid loot boxes (December 2022) cut revenue by about 14% with no gain in downloads or DAU. Random rewards came back as free, earned Starr Drops (June 2023) and drove the comeback, which shows players love randomness as a reward. The regulatory trend in 2024–2026 tightens on paid randomness for minors: Brazil bans loot-box sales to under-18s from March 2026, Belgium treats paid boxes as gambling, and Apple and Google require odds disclosure. The low-risk pattern is earned random rewards plus direct-purchase cosmetics.

### Cited Findings
- Brawl Stars removed all loot boxes on 12 December 2022 and replaced them with the deterministic Starr Road and Credits. The game lead said: "no more probabilities, no more random rewards" — [Game World Observer](https://gameworldobserver.com/2022/12/13/brawl-stars-loot-boxes-removed-supercell); [Game Developer](https://gamedeveloper.com/business/supercell-pulls-loot-boxes-from-brawl-stars-in-favor-of-deterministic-rewards-)
- Over the five months after removal (excluding December), revenue fell 14%: iOS -18%, Android -11%, with high-RPD countries hit hardest. There was no change in downloads or DAU, and "no tracked KPI improved". Deconstructor of Fun calls the abrupt rollout the main mistake and says the old and new systems should have run in parallel. It agrees that a game with average player age around 13 shouldn't depend on heavy box spending — [Deconstructor of Fun, Why removing loot boxes in Brawl Stars failed](https://www.deconstructoroffun.com/blog/why-removing-loot-boxes-in-brawlstars-failed)
- Supercell's own account:
  - MAU hit an all-time low in March 2023.
  - Starr Drops (June 2023) are free random rewards earned from wins (three drops per eight wins) and were placed in social, ranked and live-ops areas. D30 retention began recovering when they launched.
  - "We had to infuse rewards once again with excitement"; random rewards are exciting for players, "found out the hard way".
  - Before the changes, players who had played for a year had unlocked only 0.9 Legendaries on average.
  - — [mobilegamer.biz](https://mobilegamer.biz/supercell-explains-brawl-stars-big-comeback-from-an-all-time-low-to-8-8x-revenue/)
- Brawl Stars release notes from August 2026 still list Starr Drops and Chaos Drops, 0–2 per day, so earned random rewards persist in 2026 — [Supercell release notes Aug 2026](https://supercell.com/en/games/brawlstars/blog/release-notes/release-notes-august-2026)
- Brazil: Lei 15.211/2025 (signed September 2025) bans loot-box sales to under-18s from March 2026. It is part of a child online-safety law and is framed as public-health harm reduction, not gambling classification — [PC Gamer](https://www.pcgamer.com/gaming-industry/brazils-president-has-signed-a-ban-on-selling-loot-boxes-to-minors-as-part-of-a-larger-online-child-safety-law); [Wccftech](https://wccftech.com/brazil-president-signs-law-to-ban-loot-boxes/); [GameDev.net state of play 2025](https://gamedev.net/news/725-loot-box-state-of-play-2025-a-ban-in-brazil-non-compliance-in-australia-a/)
- Belgium has treated paid loot boxes as gambling since 2018, and reporting says enforcement has been weak. The Netherlands' position is unsettled: attempts to penalize EA over FIFA packs were overturned in court, and a 2022 push for a ban didn't materialize. Sources conflict on whether the Dutch ban is "outright" — [Siege.gg on EU 2025](https://siege.gg/news/several-eu-countries-have-introduced-stricter-regulations-on-loot-boxes-in-games-in-2025); [Programming Insider 2026 overview](https://programminginsider.com/loot-boxes-regulation-and-where-the-line-sits-in-2026/)
- Apple App Store Guideline 3.1.1 (since December 2017) requires apps offering loot boxes or randomized virtual items for purchase to disclose the odds before purchase. Google Play adopted a similar requirement — [PC Gamer](https://www.pcgamer.com/apple-now-requires-app-store-games-to-disclose-loot-box-odds/); [Fenwick on Google Play](https://fenwick.com/insights/publications/google-play-now-requires-disclosure-of-loot-box-odds)
- Academic view: companies seldom drop monetization when regulated, and instead change how they monetize. Some games are simply not released in restrictive countries — [Programming Insider](https://programminginsider.com/loot-boxes-regulation-and-where-the-line-sits-in-2026/); [Xiao, Stanford TTLF WP 110](https://law.stanford.edu/wp-content/uploads/2023/12/TTLF-WP-110-Xiao.pdf)

### Inferences
- In Smiles, boxes are bought with coins, and coins can be bought with Stars. Under most regimes that makes them paid loot boxes, indirectly. Low-effort de-risking:
  1. Show odds per rarity in the box UI. This is required by Apple and Google for in-app sales and is good practice in a TMA.
  2. Keep earned boxes, as Starr Drops do: a free box for N wins per day.
  3. Sell featured skins directly for coins or Stars alongside boxes. Direct purchase captures the deliberate buyer, while boxes capture the excitement seeker.
  4. Add duplicate protection or pity.
- Brawl Stars shows that pulling randomness completely hurts both revenue and fun. Smiles should keep randomness, but move it toward earned rewards.
- Telegram's audience is heavy in CIS countries and Brazil is a sizable TMA market. Brazil's March 2026 rule matters if the game targets Brazilian minors. The Telegram Mini App user's age is not verified, so consider not selling boxes directly for Stars.

### Gaps
- I did not verify the UK (voluntary industry principles, 2023) or Australia (classification changes from September 2024: paid loot boxes M, simulated gambling R18+) in this session. These are from background knowledge and should be confirmed.
- Telegram's own policy on randomized items bought with Stars was not researched.
- No data on cosmetic conversion rates for boxes versus direct purchase.

## Onboarding/FTUE for skill-based PvP: guaranteed first wins via bots, new-player ELO, early churn

### Takeaway
Major PvP titles (Clash Royale, Fortnite, PUBG, Apex Mobile, Naraka) use bots in early matches so new players win and learn without penalty. The rationale is that players who win more than they lose retain better, and early loss streaks churn players for good. Undisclosed bots can backfire when players notice. Quantitative public evidence is thin; the strongest figure is a secondhand report that PUBG players spent about 50% more time after AI opponents were added.

### Cited Findings
- Naavik on bots, ratings and liquidity:
  - Clash Royale, PUBG and Fortnite use bots so new players practice "without penalty". Early bot games "give them the wins (and thus the confidence) that lift the chances of retention".
  - Players who win more games than they lose are more commonly retained.
  - Fixes for early losing: bots, or smaller penalties for losses relative to the reward for wins.
  - Sequential early losses against more skilled opponents can "churn them for good".
  - Bots fill low-liquidity pools; widen matching criteria over time to keep waits short; add bots if many players exit during matchmaking.
  - — [Naavik, Guide to matchmaking](https://naavik.co/digest/guide-to-matchmaking/)
- Fortnite matchmakes new players against bots. Apex Legends Mobile uses bots in early lobbies to teach touch controls and to keep newcomers away from veterans — [Naavik](https://naavik.co/digest/guide-to-matchmaking/); [AFK Gaming](https://afkgaming.com/mobileesports/guide/does-apex-legends-mobile-have-bots)
- After AI opponents were added, PUBG players reportedly spent about 50% more time and played significantly more matches. This is research reported secondhand — [Digital Trends](https://www.digitaltrends.com/gaming/gaming-against-ai-could-make-you-more-confident-with-real-teammates/)
- Counter-evidence: Naraka: Bladepoint's hidden bot first match was meant to give an easy win, but it made some players quit when they noticed — [PC Gamer](https://www.pcgamer.com/uk/naraka-bladepoint-bots/). Speculation that Marvel Rivals inserts bots after loss streaks drew criticism mainly about transparency — [Push Square](https://pushsquare.com/news/2024/12/conspiratorial-marvel-rivals-report-suggests-bots-in-quickplay-always-part-of-the-plan)
- Duolingo: retention is most fragile in the first 7 days, and getting users through that week substantially improves long-term retention — [Lenny's Newsletter](https://www.lennysnewsletter.com/p/behind-the-product-duolingo-streaks)
- Brawl Stars: before the 2023 fixes, even the most engaged players needed about 10 months to unlock a Legendary. Over-slow early progression was a root cause of decline — [mobilegamer.biz](https://mobilegamer.biz/supercell-explains-brawl-stars-big-comeback-from-an-all-time-low-to-8-8x-revenue/)

### Inferences
- For Smiles (async duels, small pool):
  1. The first 1–3 online duels should be against tuned-down bots, or against bot accounts that adapt aim error to the player.
  2. Use asymmetric ELO for newbies: provisional K-factor high for gains and low for losses during the first ~10 games, or no rating loss in the lowest league, as Clash Royale's arena floors do.
  3. Present bots as regular "players". Bot accounts with names already exist; avoid making them obviously scripted.
  4. Front-load rewards in the first 7 days: the level road and the "newcomer path" should be front-heavy.
  5. Track first-duel outcome against D1/D7. This is the single most useful early-churn metric to log.
- With a small pool, liquidity is the binding constraint. Async play already helps, and bot backfill whenever waits exceed N seconds is mandatory.

### Gaps
- No public first-party data (Supercell, Kitka/Stumble Guys) on the retention lift from a guaranteed first win. The PUBG number is secondhand, and the original study was not fetched.

## Social comparison and notifications: "friend beat your score", rival notifications

### Takeaway
No rigorous public study quantifies the lift from "friend beat your score" or rival notifications. Evidence is vendor guidance and platform design guidance, plus Duolingo's indirect evidence: leagues are the social-comparison mechanic with +17% time and significant D1/D7 gains, and Duolingo treats notification volume as a scarce, CEO-gated resource. Spam risks opt-outs.

### Cited Findings
- Meta's Instant Games docs recommend prompting challenges and leaderboard updates after a high score, at the end of a level, or when a friend's score is beaten. This is design guidance without data — [Facebook developers, Instant Games retain](https://developers.facebook.com/documentation/games/retain/overview)
- Helpshift recommends notifying a player when another player beats their score, and warns that untimely or spammy messages lead users to disable notifications — [Helpshift](https://www.helpshift.com/blog/7-examples-of-push-notifications-that-will-bring-your-players-back-to-your-game/)
- OneSignal suggests peer-comparison messages to dormant players and claims social interdependence predicts long-term retention, without data. It also cites top-quartile mobile games' average D28 retention of only about 4% — [OneSignal](https://onesignal.com/blog/players-want-autonomy-not-just-rewards-6-ways-for-mobile-games-to-motivate-engagement/)
- Duolingo could not raise notification volume without strong justification and CEO approval. It shipped "dozens of small and medium wins" in notifications that compounded into DAU growth, with no individual figures — [Lenny's Newsletter](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)
- Duolingo leagues (social comparison among peers of similar level) produced +17% learning time and 3x highly engaged learners — [Lenny's Newsletter](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)

### Inferences
- Smiles already has "you were overtaken" and a league event feed. In a Telegram bot, each message costs trust: users can block the bot, and Telegram limits unsolicited bot messages. A suggested budget:
  - at most 1 proactive message per day;
  - priority order: streak at risk, then your turn in a duel (transactional and highest value for async), then "rival overtook you", then events;
  - suppress messages for users active within the last ~2 hours.
- The most valuable "social" notification for async duels is transactional ("your opponent moved"), because it unblocks play. Rival and score notifications are second-tier.

### Gaps
- No controlled study or public A/B result on friend-score or rival notifications in games 2022–2026 was found. No data on Telegram bot message opt-out or block rates for games.
