import { isStandaloneApp } from "./platform"

/**
 * Offline, with no Bible stored to search. Only the installed app fetches it
 * by itself; opening a browser tab again with a connection stores no book.
 */
export function nothingStoredMessage(): string {
  const why =
    "Sem ligação, e a Bíblia ainda não está guardada neste dispositivo."
  return isStandaloneApp()
    ? `${why} Abra a app uma vez com ligação para a guardar.`
    : `${why} A app instalada guarda-a para ler sem ligação.`
}
