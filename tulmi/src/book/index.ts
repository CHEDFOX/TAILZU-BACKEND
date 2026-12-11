/**
 * THE BOOK: WHAT A PERSON TELLS THEIR BOTS TO KEEP, BY KIND, READ BACK EXACTLY (docs/book.md).
 *
 * One door for everything outside this folder: the types, the service the bots, Talk and the screens go through, the stores,
 * the bots' tools and the pure rules (names, amounts, quick road, ledger).
 */
export * from "./types.js";
export { bookService } from "./service.js";
export { bookStore, memoryBookStore } from "./store.js";
export { BOOK_TOOLS, runBookTool } from "./tools.js";
export { readQuick, type Quick } from "./quick.js";
export { personKey, samePerson, readAmount, money } from "./words.js";
export { balances } from "./ledger.js";
