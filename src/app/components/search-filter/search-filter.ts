import { NEW_TESTAMENT_GROUPS, OLD_TESTAMENT_GROUPS } from "../../bible-canon"
import type { SearchFilter } from "../../services/native-chrome.types"

const GROUPS = [...OLD_TESTAMENT_GROUPS, ...NEW_TESTAMENT_GROUPS]
const booksOf = (groups: typeof GROUPS) =>
  groups.flatMap((group) => group.books)
const CANON = booksOf(GROUPS)

/** The chosen book ids; none for the whole Bible. */
export const chosenBooks = (value: string): string[] =>
  value ? value.split(",") : []

const inCanonOrder = (books: string[]) =>
  CANON.filter((book) => books.includes(book))

/**
 * Books as the search takes them: canon order, so a choice reads the same
 * however it was made, and "" for none or all.
 */
export function filterValue(books: string[]): string {
  const ordered = inCanonOrder(books)
  return ordered.length === CANON.length ? "" : ordered.join(",")
}

/** Whether every book of `option` (one, or a block's) is chosen. */
export function holds(value: string, option: string): boolean {
  const chosen = chosenBooks(value)
  return chosenBooks(option).every((book) => chosen.includes(book))
}

/**
 * A tap on a book or a block: all its books go in, or come out. All of them
 * stay listed, so their boxes stay ticked; filterValue reads that as "".
 */
export function toggled(value: string, option: string): string {
  const books = chosenBooks(option)
  const others = chosenBooks(value).filter((book) => !books.includes(book))
  return inCanonOrder(
    holds(value, option) ? others : [...others, ...books],
  ).join(",")
}

/** The testaments, then each block with its books. */
export function filterSections(
  bookName: (id: string) => string,
): SearchFilter["sections"] {
  return [
    {
      title: "Testamentos",
      options: [
        {
          value: booksOf(OLD_TESTAMENT_GROUPS).join(","),
          label: "Antigo Testamento",
        },
        {
          value: booksOf(NEW_TESTAMENT_GROUPS).join(","),
          label: "Novo Testamento",
        },
      ],
    },
    ...GROUPS.map((group) => ({
      title: group.name,
      options: [
        ...(group.books.length > 1
          ? [{ value: group.books.join(","), label: `${group.name} (todos)` }]
          : []),
        ...group.books.map((book) => ({ value: book, label: bookName(book) })),
      ],
    })),
  ]
}

/** What is chosen, in a few words. */
export function filterLabel(
  value: string,
  sections: SearchFilter["sections"],
): string {
  if (!value) return "Toda a Bíblia"
  const named = sections
    .flatMap((section) => section.options)
    .find((option) => option.value === value)
  return named
    ? named.label.replace(" (todos)", "")
    : `${chosenBooks(value).length} livros`
}
