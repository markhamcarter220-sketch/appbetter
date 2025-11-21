// BetterBets - Live Sports Betting Odds Scanner
import React, { useState, useEffect, useCallback } from "react";
import "./App.css";

// =========================
// CONFIG
// =========================
const API_KEY = "6405d87d1bd88ac5845de2eaf468a305";

const SPORTS = [
  { group: "🏈 Pro Football", value: "americanfootball_nfl", label: "NFL" },
  { group: "🏈 Pro Football", value: "americanfootball_cfl", label: "CFL" },
  { group: "🎓 College Football", value: "americanfootball_ncaaf", label: "NCAAF" },

  { group: "🏀 Pro Basketball", value: "basketball_nba", label: "NBA" },
  { group: "🏀 Pro Basketball", value: "basketball_wnba", label: "WNBA" },
  { group: "🎓 College Basketball", value: "basketball_ncaab", label: "NCAAB" },

  { group: "⚾ Baseball", value: "baseball_mlb", label: "MLB" },

  { group: "🏒 Hockey", value: "icehockey_nhl", label: "NHL" },

  { group: "⚽ Soccer", value: "soccer_usa_mls", label: "MLS" },
  { group: "⚽ Soccer", value: "soccer_epl", label: "EPL" },
  {
    group: "⚽ Soccer",
    value: "soccer_uefa_champs_league",
    label: "UEFA Champions League",
  },
  { group: "⚽ Soccer", value: "soccer_spain_la_liga", label: "La Liga" },
  { group: "⚽ Soccer", value: "soccer_italy_serie_a", label: "Serie A" },
  { group: "⚽ Soccer", value: "soccer_france_ligue_one", label: "Ligue 1" },
  {
    group: "⚽ Soccer",
    value: "soccer_germany_bundesliga",
    label: "Bundesliga",
  },

  { group: "🥊 Combat", value: "mma_mixed_martial_arts", label: "MMA" },
  { group: "🥊 Combat", value: "mma_ufc", label: "UFC" },

  { group: "🎾 Tennis", value: "tennis_atp", label: "ATP" },
  { group: "🎾 Tennis", value: "tennis_wta", label: "WTA" },
];

// =========================
// HELPER FUNCTIONS
// =========================

function americanToDecimal(odds) {
  if (odds > 0) return 1 + odds / 100;
  // odds is negative
  return 1 - 100 / odds;
}

function impliedProbability(odds) {
  if (odds > 0) return 100 / (odds + 100);
  return -odds / (-odds + 100);
}

function decimalToAmerican(dec) {
  if (!isFinite(dec) || dec <= 1) return 0;
  if (dec >= 2) return Math.round((dec - 1) * 100);
  return Math.round(-100 / (dec - 1));
}

function formatAmerican(odds) {
  if (odds === null || odds === undefined) return "-";
  return odds > 0 ? `+${odds}` : `${odds}`;
}

function formatOddsWithUnit(americanOdds, format) {
  if (americanOdds === null || americanOdds === undefined) return "-";
  if (format === "decimal") {
    const dec = americanToDecimal(americanOdds);
    if (!isFinite(dec) || dec <= 1) return "-";
    return dec.toFixed(2);
  }
  return formatAmerican(americanOdds);
}

function formatDateTime(isoStr) {
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function classifyMarketKey(key) {
  const main = ["h2h", "spreads", "totals"];
  return main.includes(key) ? "main" : "props";
}

/**
 * Devig fair probability using best odds across books for a given market.
 * - Collect all outcomes (for same line/point where applicable)
 * - Convert best odds -> implied probability
 * - Normalize so probabilities sum to 1 (remove vig)
 */
function computeFairProbability(
  game,
  marketKey,
  outcomeName,
  outcomePoint,
  fallbackOdds
) {
  if (!game.bookmakers) return impliedProbability(fallbackOdds);

  const marketOutcomes = {};

  game.bookmakers.forEach((bm) => {
    (bm.markets || []).forEach((mkt) => {
      if (mkt.key !== marketKey) return;
      (mkt.outcomes || []).forEach((o) => {
        const samePoint =
          outcomePoint == null ||
          typeof o.point !== "number" ||
          Math.abs(o.point - (outcomePoint || 0)) < 0.01;

        if (typeof o.price === "number" && samePoint) {
          if (!marketOutcomes[o.name]) {
            marketOutcomes[o.name] = [];
          }
          marketOutcomes[o.name].push(o.price);
        }
      });
    });
  });

  // No usable market data – fall back to book price
  if (Object.keys(marketOutcomes).length === 0) {
    return impliedProbability(fallbackOdds);
  }

  const bestOdds = {};
  Object.keys(marketOutcomes).forEach((name) => {
    bestOdds[name] = Math.max(...marketOutcomes[name]);
  });

  const impliedProbs = {};
  Object.keys(bestOdds).forEach((name) => {
    impliedProbs[name] = impliedProbability(bestOdds[name]);
  });

  const totalImplied = Object.values(impliedProbs).reduce((a, b) => a + b, 0);

  if (!isFinite(totalImplied) || totalImplied <= 0) {
    return impliedProbability(fallbackOdds);
  }

  const fairProbs = {};
  Object.keys(impliedProbs).forEach((name) => {
    fairProbs[name] = impliedProbs[name] / totalImplied;
  });

  let p = fairProbs[outcomeName];
  if (!p || !isFinite(p)) {
    p = impliedProbability(fallbackOdds);
  }

  return Math.max(0.0001, Math.min(0.9999, p));
}

// Arbitrage calculator (H2H / 1X2)
function buildArbResults(games, selectedBookKeys, minRoi) {
  const results = [];

  games.forEach((game) => {
    const matchLabel = `${game.home_team} vs ${game.away_team}`;
    const timeLabel = formatDateTime(game.commence_time);
    const league = game.sport_title || "";

    const marketsByKey = {};
    (game.bookmakers || []).forEach((bm) => {
      if (selectedBookKeys.length && !selectedBookKeys.includes(bm.key)) return;
      (bm.markets || []).forEach((mkt) => {
        if (mkt.key !== "h2h") return;
        if (!marketsByKey[mkt.key]) marketsByKey[mkt.key] = [];
        marketsByKey[mkt.key].push({ bm, mkt });
      });
    });

    Object.values(marketsByKey).forEach((entries) => {
      const bestByOutcome = {};

      entries.forEach(({ bm, mkt }) => {
        (mkt.outcomes || []).forEach((o) => {
          if (typeof o.price !== "number") return;
          const key = o.name;
          const existing = bestByOutcome[key];
          if (!existing || o.price > existing.bestOdds) {
            bestByOutcome[key] = {
              outcomeName: o.name,
              bestOdds: o.price,
              bookKey: bm.key,
              bookName: bm.title,
            };
          }
        });
      });

      const outcomes = Object.values(bestByOutcome);
      if (outcomes.length < 2) return; // need at least 2 outcomes (2-way or 3-way)

      const invs = outcomes.map((o) => 1 / americanToDecimal(o.bestOdds));
      const sumInv = invs.reduce((a, b) => a + b, 0);
      const roi = (1 / sumInv - 1) * 100;

      if (roi <= 0 || roi < minRoi) return;

      const baseStake = 100;
      const stakes = outcomes.map((o, idx) => {
        const share = invs[idx] / sumInv;
        return {
          ...o,
          sharePercent: share * 100,
          stake: baseStake * share,
        };
      });

      results.push({
        id: `${game.id || game.commence_time}-arb-${timeLabel}-${matchLabel}`,
        match: matchLabel,
        time: timeLabel,
        league,
        roi,
        stakes,
      });
    });
  });

  results.sort((a, b) => b.roi - a.roi);
  return results;
}

// Parlay EV from legs using book odds + fair probabilities
function computeParlayFromLegs(legs, stake) {
  let bookDec = 1;
  let fairProbProduct = 1;

  legs.forEach((leg) => {
    const legDec = americanToDecimal(leg.odds);
    bookDec *= legDec;
    fairProbProduct *= leg.fairProb;
  });

  const payout = bookDec * stake;
  const profit = payout - stake;
  const evPercent = bookDec * fairProbProduct - 1;
  const evPct = evPercent * 100;

  return {
    bookDec,
    fairProbProduct,
    payout,
    profit,
    ev: evPct,
  };
}

// =========================
// MAIN APP
// =========================

function App() {
  // "ev" | "arb"
  const [mode, setMode] = useState("ev");

  const [sport, setSport] = useState("all");
  const [marketType, setMarketType] = useState("all");
  const [book, setBook] = useState("");
  const [minEdge, setMinEdge] = useState("0"); // minimum edge / ROI
  const [stake, setStake] = useState("10");
  const [oddsFormat, setOddsFormat] = useState("american"); // "american" | "decimal"

  const [scanStatus, setScanStatus] = useState(
    'Tap "Scan" to pull live odds and surface value.'
  );
  const [loading, setLoading] = useState(false);

  const [evResults, setEvResults] = useState([]);
  const [arbResults, setArbResults] = useState([]);
  const [parlayLegs, setParlayLegs] = useState([]);
  const [parlayMessage, setParlayMessage] = useState("");
  const [parlayStats, setParlayStats] = useState(null);

  const [lastPriceMap, setLastPriceMap] = useState({});
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [refreshSeconds, setRefreshSeconds] = useState(60);
  
  // CREDIT OPTIMIZATION: Track API calls and sport rotation
  const [apiCallCount, setApiCallCount] = useState(0);
  const [rotationIndex, setRotationIndex] = useState(0);
  const [currentSports, setCurrentSports] = useState([]);

  const scanEV = useCallback(async (fromAuto = false) => {
    if (!fromAuto) {
      setLoading(true);
      setScanStatus("Scanning live odds…");
      setEvResults([]);
      setArbResults([]);
      setParlayStats(null);
      setParlayMessage("");
    }

    const minEdgeNum = parseFloat(minEdge) || 0;
    const minArbRoi = minEdgeNum;

    try {
      let allGames = [];
      let sportsToFetch = [];
      let newRotationIndex = rotationIndex;
      
      // CREDIT OPTIMIZATION: Determine which sports to fetch with rotation
      if (sport === "all") {
        // Fetch only 2 sports at a time, rotating through all available sports
        const allSportKeys = SPORTS.map(s => s.value);
        const totalSports = allSportKeys.length;
        
        // Get 2 sports starting from current rotation index
        sportsToFetch = [
          allSportKeys[newRotationIndex % totalSports],
          allSportKeys[(newRotationIndex + 1) % totalSports]
        ];
        
        // Update rotation index for next scan
        newRotationIndex = (newRotationIndex + 2) % totalSports;
        setRotationIndex(newRotationIndex);
        
        // Store which sports we're scanning for display
        setCurrentSports(sportsToFetch.map(key => 
          SPORTS.find(s => s.value === key)?.label || key
        ));
      } else {
        sportsToFetch = [sport];
        setCurrentSports([SPORTS.find(s => s.value === sport)?.label || sport]);
      }

      // Fetch odds for each sport
      for (const sportKey of sportsToFetch) {
        const url =
          `https://api.the-odds-api.com/v4/sports/${sportKey}/odds` +
          `?apiKey=${API_KEY}` +
          `&regions=us` +
          `&oddsFormat=american` +
          `&markets=` +
          [
            "h2h",
            "spreads",
            "totals"
            // REMOVED player props to save credits: player_points, player_assists, 
            // player_rebounds, player_pass_tds, player_rush_yds, player_rec_yds
          ].join(",");

        const res = await fetch(url);
        
        // Track API call for credit monitoring
        setApiCallCount(prev => prev + 1);
        
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          console.warn(`API error for ${sportKey}: ${res.status}: ${text || res.statusText}`);
          continue; // Skip this sport and continue with others
        }

        const data = await res.json();
        allGames = allGames.concat(data);
      }

      const data = allGames;
      const newEvResults = [];
      const newPriceMap = {};

      data.forEach((game) => {
        const matchLabel = `${game.home_team} vs ${game.away_team}`;
        const timeLabel = formatDateTime(game.commence_time);

        (game.bookmakers || []).forEach((bm) => {
          if (book && bm.key !== book) return;

          (bm.markets || []).forEach((mkt) => {
            const bucket = classifyMarketKey(mkt.key);
            if (marketType !== "all" && bucket !== marketType) return;

            const marketLabel = mkt.key.replace(/_/g, " ");

            (mkt.outcomes || []).forEach((o) => {
              const price = o.price;
              if (typeof price !== "number") return;

              const userDec = americanToDecimal(price);
              const fairProb = computeFairProbability(
                game,
                mkt.key,
                o.name,
                o.point,
                price
              );
              const fairDec = 1 / fairProb;
              const fairAm = decimalToAmerican(fairDec);

              // Edge vs fair: userDec / fairDec - 1
              const edgePercent = (userDec / fairDec - 1) * 100;

              // Filter unreasonable or low edges
              if (edgePercent < minEdgeNum || edgePercent > 80 || edgePercent < -80) {
                return;
              }

              const id =
                (game.id || game.commence_time) +
                "-" +
                bm.key +
                "-" +
                mkt.key +
                "-" +
                o.name +
                (o.point != null ? `-${o.point}` : "");

              const prevPrice = lastPriceMap[id];
              const lineMove = prevPrice !== undefined ? price - prevPrice : 0;
              newPriceMap[id] = price;

              newEvResults.push({
                id,
                match: matchLabel,
                time: timeLabel,
                league: game.sport_title || sport,
                bookKey: bm.key,
                bookName: bm.title,
                marketKey: mkt.key,
                marketLabel,
                bucket,
                outcomeName: o.name,
                point: o.point,
                odds: price,
                userDec,
                fairProb,
                fairDec,
                fairAm,
                evPercent: edgePercent,
                lineMove,
              });
            });
          });
        });
      });

      newEvResults.sort((a, b) => b.evPercent - a.evPercent);
      setEvResults(newEvResults);
      setLastPriceMap(newPriceMap);

      // For arbitrage, check ALL books for cross-book opportunities
      const newArbs = buildArbResults(data, [], minArbRoi);
      setArbResults(newArbs);

      const totalCount = mode === "ev" ? newEvResults.length : newArbs.length;
      const sportsScanned = sport === "all" ? currentSports.join(", ") : "";

      setScanStatus(
        totalCount
          ? `Scan complete. ${sportsScanned ? `Scanned: ${sportsScanned}. ` : ""}Adjust filters or switch EV / Arbitrage.`
          : `No bets met your filters. ${sportsScanned ? `Scanned: ${sportsScanned}. ` : ""}Try lowering thresholds or switching sports.`
      );
    } catch (err) {
      console.error("Scan error:", err);
      setScanStatus(
        "Error pulling odds: " + (err.message || "Unknown error (see console).")
      );
    } finally {
      if (!fromAuto) setLoading(false);
    }
  }, [sport, book, marketType, minEdge, mode, lastPriceMap, rotationIndex, currentSports]);

  // Auto-refresh interval
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      scanEV(true);
    }, refreshSeconds * 1000);
    return () => clearInterval(id);
  }, [autoRefresh, refreshSeconds, scanEV]);

  // Parlay handlers
  const toggleLeg = (leg) => {
    setParlayStats(null);
    setParlayMessage("");
    setParlayLegs((prev) => {
      const exists = prev.find((l) => l.id === leg.id);
      if (exists) {
        return prev.filter((l) => l.id !== leg.id);
      }
      if (prev.length >= 10) {
        setParlayMessage("Parlay supports up to 10 legs in this version.");
        return prev;
      }
      return [...prev, leg];
    });
  };

  const clearParlay = () => {
    setParlayLegs([]);
    setParlayStats(null);
    setParlayMessage("");
  };

  const removeParlayIndex = (index) => {
    setParlayStats(null);
    setParlayMessage("");
    setParlayLegs((prev) => prev.filter((_, i) => i !== index));
  };

  const calculateParlay = () => {
    const stakeNum = parseFloat(stake) || 0;
    if (parlayLegs.length < 2) {
      setParlayMessage("Add at least 2 legs to build a parlay.");
      setParlayStats(null);
      return;
    }
    if (stakeNum <= 0) {
      setParlayMessage("Enter a positive stake amount.");
      setParlayStats(null);
      return;
    }

    const stats = computeParlayFromLegs(parlayLegs, stakeNum);
    setParlayStats(stats);
    setParlayMessage("");
  };

  const renderLineMoveArrow = (lineMove) => {
    if (!lineMove || isNaN(lineMove) || lineMove === 0) return null;
    const up = lineMove > 0;
    const magnitude = Math.min(1.8, 1 + Math.abs(lineMove) / 50);
    const symbol = up ? "▲" : "▼";
    const color = up ? "#4ade80" : "#f97373";

    return (
      <span
        style={{
          marginLeft: 6,
          color,
          fontSize: `${12 * magnitude}px`,
          verticalAlign: "middle",
        }}
      >
        {symbol}
      </span>
    );
  };

  // Build results list
  let mainResults;
  if (mode === "ev") {
    mainResults = evResults.map((leg) => {
      const inParlay = parlayLegs.some((l) => l.id === leg.id);
      return (
        <div key={leg.id} className="result-card">
          <div className="flex-between">
            <div style={{ fontSize: 13, fontWeight: 600 }}>{leg.match}</div>
            <div className="tag tag-ev">
              {leg.evPercent >= 0 ? "+" : ""}
              {leg.evPercent.toFixed(1)}% Edge
            </div>
          </div>
          <div
            className="small"
            style={{ color: "var(--text-muted)", marginTop: 2 }}
          >
            {leg.league || ""}
            {leg.time ? " • " + leg.time : ""}
          </div>
          <div className="pill-row">
            <span className="pill pill-strong">{leg.bookName}</span>
            <span className="pill">
              {leg.marketLabel}
              {leg.point != null ? ` (${leg.point})` : ""}
            </span>
          </div>
          <div style={{ marginTop: 6, fontSize: 13 }}>
            <strong>{leg.outcomeName}</strong>
          </div>
          <div className="small" style={{ marginTop: 2 }}>
            Book:{" "}
            <strong>{formatOddsWithUnit(leg.odds, oddsFormat)}</strong>
            {renderLineMoveArrow(leg.lineMove)}
            &nbsp;• Fair:{" "}
            <strong>{formatOddsWithUnit(leg.fairAm, oddsFormat)}</strong>
            &nbsp;• Edge:{" "}
            <span
              className={leg.evPercent >= 0 ? "ev-positive" : "ev-negative"}
            >
              {leg.evPercent >= 0 ? "+" : ""}
              {leg.evPercent.toFixed(1)}%
            </span>
          </div>
          <button
            className="btn-outline"
            style={{ marginTop: 6 }}
            onClick={() => toggleLeg(leg)}
          >
            {inParlay ? "Remove from Parlay" : "Add to Parlay"}
          </button>
        </div>
      );
    });
  } else {
    // Arbitrage mode
    mainResults = arbResults.map((arb) => {
      return (
        <div key={arb.id} className="result-card">
          <div className="flex-between">
            <div style={{ fontSize: 13, fontWeight: 600 }}>{arb.match}</div>
            <div className="tag tag-ev">{arb.roi.toFixed(2)}% Arb ROI</div>
          </div>
          <div
            className="small"
            style={{ color: "var(--text-muted)", marginTop: 2 }}
          >
            {arb.league || ""}
            {arb.time ? " • " + arb.time : ""}
          </div>
          <div className="small" style={{ marginTop: 4 }}>
            Stake split for $100 total:
          </div>
          <ul className="small" style={{ marginTop: 4, paddingLeft: 18 }}>
            {arb.stakes.map((s, idx) => (
              <li key={idx}>
                <strong>{s.outcomeName}</strong> @{" "}
                {formatOddsWithUnit(s.bestOdds, oddsFormat)} ({s.bookName}) –{" "}
                {s.sharePercent.toFixed(1)}% ≈ ${s.stake.toFixed(2)}
              </li>
            ))}
          </ul>
          <div className="small" style={{ marginTop: 4 }}>
            Locked profit regardless of outcome:{" "}
            <strong>{arb.roi.toFixed(2)}%</strong> on total stake (before
            fees).
          </div>
        </div>
      );
    });
  }

  const count = mode === "ev" ? evResults.length : arbResults.length;

  return (
    <div className="page">
      {/* HERO */}
      <section className="hero">
        <img src="/better-bets-logo.png" alt="Better Bets Logo" className="logo" />
        <div className="hero-actions">
          <button
            className="btn-primary"
            onClick={() => scanEV(false)}
            disabled={loading}
            data-testid="scan-now-btn"
          >
            {loading ? "Scanning…" : "Scan Now"}
          </button>
          <span className="hero-note">
            Built on The Odds API. Fair odds estimated by devigging the market.
            This is a tool, not betting advice.
          </span>
          {sport === "all" && (
            <div className="rotation-indicator" data-testid="rotation-indicator">
              🔄 Credit-Optimized: Scanning 2 sports at a time, rotating through all leagues
            </div>
          )}
          {currentSports.length > 0 && (
            <div className="current-sports" data-testid="current-sports">
              Currently scanning: <strong>{currentSports.join(" • ")}</strong>
            </div>
          )}
        </div>
      </section>

      {/* MAIN LAYOUT */}
      <section className="layout">
        {/* LEFT: RESULTS */}
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                {mode === "ev"
                  ? "Live +EV Opportunities"
                  : "Arbitrage Opportunities"}
              </div>
              <div className="panel-subtitle">{scanStatus}</div>
            </div>
            <div className="results-meta">
              <span className="tag">{count} bets</span>
            </div>
          </div>

          <div className="results-list" data-testid="results-list">{mainResults}</div>
        </div>

        {/* RIGHT: FILTERS + PARLAY */}
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Filters & Parlay Builder</div>
              <div className="panel-subtitle">
                Choose mode, dial in filters, then stack legs into 2–10 leg
                parlays.
              </div>
            </div>
          </div>

          {/* MODE + ODDS FORMAT + AUTO REFRESH */}
          <div
            style={{
              display: "flex",
              gap: 8,
              marginBottom: 10,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <div>
              <button
                className="btn-outline"
                style={{
                  borderColor:
                    mode === "ev"
                      ? "rgba(34,197,94,0.9)"
                      : "rgba(148,163,184,0.5)",
                  color: mode === "ev" ? "#bbf7d0" : "var(--text-muted)",
                  marginRight: 4,
                }}
                onClick={() => setMode("ev")}
                data-testid="mode-ev-btn"
              >
                EV
              </button>
              <button
                className="btn-outline"
                style={{
                  borderColor:
                    mode === "arb"
                      ? "rgba(34,197,94,0.9)"
                      : "rgba(148,163,184,0.5)",
                  color: mode === "arb" ? "#bbf7d0" : "var(--text-muted)",
                }}
                onClick={() => setMode("arb")}
                data-testid="mode-arb-btn"
              >
                Arbitrage
              </button>
            </div>

            <div style={{ marginLeft: "auto", fontSize: 11 }}>
              <span style={{ marginRight: 6, color: "var(--text-muted)" }}>
                Odds:
              </span>
              <button
                className="btn-outline"
                style={{
                  borderColor:
                    oddsFormat === "american"
                      ? "rgba(34,197,94,0.9)"
                      : "rgba(148,163,184,0.5)",
                  color:
                    oddsFormat === "american"
                      ? "#bbf7d0"
                      : "var(--text-muted)",
                  marginRight: 4,
                  padding: "2px 8px",
                }}
                onClick={() => setOddsFormat("american")}
              >
                American
              </button>
              <button
                className="btn-outline"
                style={{
                  borderColor:
                    oddsFormat === "decimal"
                      ? "rgba(34,197,94,0.9)"
                      : "rgba(148,163,184,0.5)",
                  color:
                    oddsFormat === "decimal"
                      ? "#bbf7d0"
                      : "var(--text-muted)",
                  padding: "2px 8px",
                }}
                onClick={() => setOddsFormat("decimal")}
              >
                Decimal
              </button>
            </div>
          </div>

          {/* CREDIT TRACKING */}
          <div className="credit-tracker" data-testid="credit-tracker">
            <div className="credit-count">
              <span className="credit-label">API Calls This Session:</span>
              <span className="credit-number">{apiCallCount}</span>
            </div>
            <div className="credit-info">
              💡 Each scan = {sport === "all" ? "2" : "1"} API call{sport === "all" ? "s" : ""}
              {sport === "all" && " (rotating through all sports)"}
            </div>
          </div>

          {/* AUTO REFRESH */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginBottom: 10,
              fontSize: 11,
              color: "var(--text-muted)",
            }}
          >
            <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              Auto-refresh
            </label>
            {autoRefresh && (
              <>
                <span>every</span>
                <select
                  value={refreshSeconds}
                  onChange={(e) => setRefreshSeconds(Number(e.target.value))}
                  style={{ maxWidth: 80 }}
                >
                  <option value={60}>60s</option>
                  <option value={120}>120s</option>
                  <option value={180}>180s</option>
                </select>
                <span style={{ color: "#f97373" }}>⚠️ Uses credits</span>
              </>
            )}
          </div>

          {/* FILTERS */}
          <div className="filters-grid">
            <div className="field">
              <label htmlFor="sport">Sport</label>
              <select
                id="sport"
                value={sport}
                onChange={(e) => setSport(e.target.value)}
              >
                <option value="all">All Sports</option>
                {Array.from(
                  new Map(SPORTS.map((s) => [s.group, true])).keys()
                ).map((group) => (
                  <optgroup key={group} label={group}>
                    {SPORTS.filter((s) => s.group === group).map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="marketType">Market Type</label>
              <select
                id="marketType"
                value={marketType}
                onChange={(e) => setMarketType(e.target.value)}
              >
                <option value="all">All markets</option>
                <option value="main">Main (ML, spreads, totals)</option>
                <option value="props">Player props only</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="book">Sportsbook</label>
              <select
                id="book"
                value={book}
                onChange={(e) => setBook(e.target.value)}
              >
                <option value="">All</option>
                <option value="draftkings">DraftKings</option>
                <option value="fanduel">FanDuel</option>
                <option value="betmgm">BetMGM</option>
                <option value="caesars">Caesars</option>
                <option value="pointsbetus">PointsBet</option>
                <option value="barstool">Barstool</option>
                <option value="betrivers">BetRivers</option>
                <option value="williamhill_us">William Hill</option>
                <option value="unibet_us">Unibet</option>
                <option value="bovada">Bovada</option>
                <option value="mybookieag">MyBookie</option>
                <option value="betonlineag">BetOnline</option>
                <option value="lowvig">LowVig</option>
                <option value="wynnbet">WynnBET</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="minEdge">
                {mode === "ev"
                  ? "Minimum Edge vs Fair (%)"
                  : "Min Arb ROI (%)"}
              </label>
              <input
                id="minEdge"
                type="number"
                step="0.1"
                value={minEdge}
                onChange={(e) => setMinEdge(e.target.value)}
              />
            </div>
          </div>

          {/* PARLAY BUILDER */}
          <div
            style={{
              marginTop: 14,
              borderTop: "1px solid var(--border-subtle)",
              paddingTop: 10,
            }}
          >
            <div className="panel-header" style={{ marginBottom: 6 }}>
              <div>
                <div className="panel-title">Parlay Builder (2–10 Legs)</div>
                <div className="panel-subtitle">
                  Tap "Add to Parlay" on EV bets, then plug in your stake.
                </div>
              </div>
            </div>

            <div
              id="parlayBox"
              className="small"
              style={{ color: "var(--text-muted)" }}
            >
              {parlayLegs.length === 0 ? (
                <>No legs selected yet. Tap "Add to Parlay" above.</>
              ) : (
                <>
                  <div className="flex-between">
                    <div className="small">
                      Legs selected: <strong>{parlayLegs.length}</strong> (min 2
                      / max 10)
                    </div>
                    <button className="parlay-remove" onClick={clearParlay}>
                      Clear all
                    </button>
                  </div>
                  {parlayLegs.map((leg, i) => (
                    <div key={leg.id} className="parlay-leg">
                      <div className="parlay-leg-header">
                        <div>
                          <strong>{i + 1}.</strong> {leg.outcomeName}
                        </div>
                        <button
                          className="parlay-remove"
                          onClick={() => removeParlayIndex(i)}
                        >
                          ✕
                        </button>
                      </div>
                      <div className="parlay-meta">
                        {leg.match}
                        <br />
                        {leg.bookName} • {leg.marketLabel}
                        {leg.point != null ? ` (${leg.point})` : ""} •{" "}
                        {formatOddsWithUnit(leg.odds, oddsFormat)}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="parlay-controls">
              <div className="field" style={{ flex: "0 0 auto" }}>
                <label htmlFor="parlayStake">Stake ($)</label>
                <input
                  id="parlayStake"
                  className="input"
                  type="number"
                  step="0.01"
                  value={stake}
                  onChange={(e) => setStake(e.target.value)}
                />
              </div>
              <button className="btn-outline" onClick={calculateParlay} data-testid="calculate-parlay-btn">
                Calculate Parlay EV & Payout
              </button>
            </div>

            <div id="parlayResult" style={{ marginTop: 8 }}>
              {parlayMessage && (
                <div className="result-card small ev-negative">
                  {parlayMessage}
                </div>
              )}
              {parlayStats && (
                <div className="result-card small" data-testid="parlay-stats">
                  <div>
                    <strong>Parlay Summary ({parlayLegs.length} legs)</strong>
                  </div>
                  <div style={{ marginTop: 4 }}>
                    Stake:{" "}
                    <strong>
                      ${parseFloat(stake || "0").toFixed(2)}
                    </strong>
                    <br />
                    Combined book decimal odds:{" "}
                    <strong>{parlayStats.bookDec.toFixed(2)}x</strong>
                    <br />
                    Combined fair probability:{" "}
                    <strong>
                      {(parlayStats.fairProbProduct * 100).toFixed(1)}%
                    </strong>
                    <br />
                    Implied fair decimal:{" "}
                    <strong>
                      {parlayStats.fairProbProduct > 0
                        ? (1 / parlayStats.fairProbProduct).toFixed(2) + "x"
                        : "-"}
                    </strong>
                    <br />
                    Expected payout if it hits:{" "}
                    <strong>${parlayStats.payout.toFixed(2)}</strong>
                    <br />
                    Profit on win:{" "}
                    <strong>${parlayStats.profit.toFixed(2)}</strong>
                    <br />
                    Parlay EV vs fair:{" "}
                    <strong
                      className={
                        parlayStats.ev >= 0 ? "ev-positive" : "ev-negative"
                      }
                    >
                      {parlayStats.ev >= 0 ? "+" : ""}
                      {parlayStats.ev.toFixed(1)}%
                    </strong>
                  </div>
                </div>
              )}
            </div>

            <div className="footer-note">
              Better Bets helps you find pricing edges. Always gamble
              responsibly. This is not financial or betting advice.
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default App;
