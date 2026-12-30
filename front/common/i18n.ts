import { computed, ref, watchEffect } from "vue";
import { countries, maps } from "../../data/translations.en.json";
import { CookieHandler } from "./cookies";

export type Locale = "fr" | "en";

const fr = {
  tagline: "Localiser les villes sur la carte, le plus rapidement possible",
  createGame: "Créer une partie",
  joinGame: "Rejoindre une partie",
  map: "Carte",
  noMapFound: "Aucune carte trouvée",
  difficulty: "Difficulté",
  publicGame: "Partie publique",
  publicGameTooltip: "La partie apparaîtra dans la liste des parties publiques",
  letsGo: "C'est parti",
  enterGameName: "Entrez le nom d'une partie existante :",
  join: "Rejoindre",
  publicGames: "Parties publiques",
  about: "À propos",
  reportBug: "Signaler un bug",
  original: "Demandez l'original :",

  home: "Accueil",
  start: "Commencer",
  restart: "Recommencer",
  results: "Résultats",
  notConnected: "Non connecté",
  beforeGameStart: "Début de partie dans",
  beforeNewRun: "Prochaine manche dans",
  beforeGameEnd: "Partie finie, palmarès dans",
  inside: "Dedans !",
  insideArea: "Dans la zone",
  you: "Vous",

  changeMap: "(changer)",
  inviteFriends: "Inviter des amis",
  linkToShare: "Lien à partager :",
  linkCopied: "Lien copié !",

  gameOver: "Partie terminée",
  gameRunning: "Partie en cours...",
  changeGame: "Changer de partie",
  cancel: "Annuler",
  bestScore: "C'est votre meilleur score !",
  seeAnswers: "Voir la correction",
  newGame: "Nouvelle partie",
  pickAnotherMap: "Changer de carte",
  backHome: "Retour à l'accueil",

  sendMessage: "Envoyez un message",
  hasLaunched: (player: string) => `${player} a lancé la partie`,
  hasRelaunched: (player: string) => `${player} a relancé la partie`,
  hasWon: (player: string) => `${player} a remporté la partie !`,
  hasScored: (player: string, score: number) =>
    `${player} a marqué ${score} point${score > 1 ? "s" : ""}`,
  toFind: (place: string) => `À trouver : ${place}`,
};

const en: typeof fr = {
  tagline: "Find the places on the map, as fast as you can",
  createGame: "Create a game",
  joinGame: "Join a game",
  map: "Map",
  noMapFound: "No map found",
  difficulty: "Difficulty",
  publicGame: "Public game",
  publicGameTooltip: "The game will appear in the list of public games",
  letsGo: "Let's go",
  enterGameName: "Enter the name of an existing game:",
  join: "Join",
  publicGames: "Public games",
  about: "About",
  reportBug: "Report a bug",
  original: "Ask for the original:",

  home: "Home",
  start: "Start",
  restart: "Play again",
  results: "Results",
  notConnected: "Not connected",
  beforeGameStart: "Game starts in",
  beforeNewRun: "Next round in",
  beforeGameEnd: "Game over, ranking in",
  inside: "Inside!",
  insideArea: "In the area",
  you: "You",

  changeMap: "(change)",
  inviteFriends: "Invite friends",
  linkToShare: "Link to share:",
  linkCopied: "Link copied!",

  gameOver: "Game over",
  gameRunning: "Game in progress...",
  changeGame: "Change game",
  cancel: "Cancel",
  bestScore: "This is your best score!",
  seeAnswers: "See the answers",
  newGame: "New game",
  pickAnotherMap: "Change map",
  backHome: "Back to home page",

  sendMessage: "Send a message",
  hasLaunched: (player) => `${player} started the game`,
  hasRelaunched: (player) => `${player} restarted the game`,
  hasWon: (player) => `${player} won the game!`,
  hasScored: (player, score) => `${player} scored ${score} point${score === 1 ? "" : "s"}`,
  toFind: (place) => `Find: ${place}`,
};

const cookie = new CookieHandler<string>("ams_locale");

/** The language picked earlier, else French for French-speaking browsers and English for others. */
function detectLocale(): Locale {
  const saved = cookie.read();
  if (saved === "fr" || saved === "en") return saved;
  return navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export const locale = ref<Locale>(detectLocale());
export const messages = computed(() => (locale.value === "en" ? en : fr));

watchEffect(() => {
  document.documentElement.lang = locale.value;
});

export function setLocale(value: Locale): void {
  locale.value = value;
  cookie.write(value, true);
}

/** Server texts come in French, with an English version when it differs. */
export function localize(french: string, english: string | undefined): string {
  return locale.value === "en" ? (english ?? french) : french;
}

const mapNames: Record<string, string> = { ...countries, ...maps };

/** Name of a map, a group of maps, or a difficulty level in the current language. */
export function localizeMapName(french: string): string {
  return localize(french, mapNames[french]);
}
