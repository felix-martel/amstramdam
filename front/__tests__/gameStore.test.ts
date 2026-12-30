import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { GAME_STATUS } from "../common/constants";
import { useGameStore } from "../stores/game";

describe("useGameStore", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("removes players including index 0 and deletes their pseudos", () => {
    const store = useGameStore();
    store.initialize({
      player: "p1",
      launched: false,
      pseudo: "Alice",
      game: "world",
      current: 0,
      runs: 10,
      diff: 0,
      game_name: "Villes du monde",
      leaderboard: [
        { player: "p2", score: 500, dist: 12, delta: 2.1 },
        { player: "p1", score: 300, dist: 20, delta: 3.0 },
      ],
      pseudos: { p1: "Alice", p2: "Bob" },
    });

    // Duplicate add for self or existing player is ignored.
    store.addPlayer({
      player: "p1",
      pseudo: "Alice",
      score: { player: "p1", score: 300, dist: 20, delta: 3.0 },
    });
    expect(store.leaderboard).toHaveLength(2);

    // Removing index-0 player works (regression test for old i > 0 bug).
    store.removePlayer("p2");
    expect(store.leaderboard.map((e) => e.player)).toEqual(["p1"]);
    expect("p2" in store.pseudos).toBe(false);
  });

  it("groups consecutive chat messages and tracks unread indicator", () => {
    const store = useGameStore();
    expect(store.chat.unread).toBe(false);

    store.addMessage("p1", "Salut");
    store.addMessage("p1", "Prêt ?");
    store.addMessage("p2", "Oui !");

    expect(store.chat.unread).toBe(true);
    expect(store.chat.messages).toHaveLength(2);
    expect(store.chat.messages[0]).toMatchObject({
      type: "message",
      author: "p1",
      messages: ["Salut", "Prêt ?"],
    });

    store.showChatBox();
    expect(store.chat.unread).toBe(false);
  });

  it("transitions cleanly through a full game lifecycle and detects new high score", () => {
    const store = useGameStore();
    store.setGameParams({
      map: "world",
      bbox: [
        [60, -10],
        [-40, 120],
      ],
      ssl_disabled: true,
      difficulty: 0,
      tiles: "flat",
      allow_zoom: false,
      duration: 10,
      borders: null,
    });
    store.setHighScore(1000);
    store.initialize({
      player: "p1",
      launched: false,
      pseudo: "Alice",
      game: "world",
      current: 0,
      runs: 2,
      diff: 0,
      game_name: "Villes du monde",
      leaderboard: [{ player: "p1", score: 0, dist: "-", delta: "-" }],
      pseudos: { p1: "Alice" },
    });

    store.updateStatus({
      status: GAME_STATUS.LAUNCHING,
      payload: { game: "world", runs: 2, diff: 0, by: "p1", small_scale: false },
    });
    expect(store.game.launched).toBe(true);
    expect(store.ui.state.transition).toBe(true);

    store.updateStatus({
      status: GAME_STATUS.RUNNING,
      payload: { hint: "Paris (France)", current: 0, total: 2 },
    });
    expect(store.game.currentPlace).toBe("Paris (France)");
    expect(store.ui.state.hint).toBe(true);

    store.updateStatus({
      status: GAME_STATUS.CORRECTION,
      payload: {
        results: [],
        answer: { name: "Paris", lon: 2.35, lat: 48.85 },
        leaderboard: [{ player: "p1", score: 1500, dist: 5, delta: 1.5 }],
        done: true,
        wait_time: 2.5,
      },
    });
    expect(store.showResults).toBe(true);
    expect(store.ui.state.duration).toBe(2.5);

    store.updateStatus({
      status: GAME_STATUS.FINISHED,
      payload: {
        leaderboard: [{ player: "p1", score: 1500, dist: 5, delta: 1.5 }],
        full: { places: [], records: [] },
      },
    });
    expect(store.game.launched).toBe(false);
    expect(store.ui.resultPopup).toBe(true);
    expect(store.newHighScore).toBe(true);
    expect(store.finalScore).toBe(1500);
  });
});
