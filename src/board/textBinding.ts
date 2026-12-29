/**
 * Binds a <textarea> to a Y.Text so that several people can type in one note.
 *
 * Rewriting the whole string on every key press would delete and reinsert everybody else's letters. Instead the
 * smallest changed range is worked out and only that is sent.
 *
 * Input methods (Vietnamese Telex, Japanese, ...) build a syllable in the textarea before committing it, and
 * touching the value meanwhile breaks the syllable. During a composition nothing is written in either
 * direction; remote changes are collected and the finished syllable is moved past them.
 */
import type * as Y from "yjs";

type Delta = Y.YTextEvent["delta"];
export type TextField = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd" | "setSelectionRange">;

export interface TextChange {
  index: number;
  remove: number;
  insert: string;
}

const isLowSurrogate = (text: string, at: number) => /[\uDC00-\uDFFF]/.test(text.charAt(at));

/** `caret` is where the cursor ended up: it decides which "l" was typed when "hel" becomes "hell". */
export function diffText(before: string, after: string, caret: number): TextChange {
  const suffixLimit = Math.min(before.length, after.length - Math.min(caret, after.length));
  let suffix = 0;
  while (suffix < suffixLimit && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  const prefixLimit = Math.min(before.length, after.length) - suffix;
  let prefix = 0;
  while (prefix < prefixLimit && before[prefix] === after[prefix]) prefix++;
  // Never cut an emoji in half: the two halves would be merged separately and could end up apart.
  if (prefix > 0 && (isLowSurrogate(before, prefix) || isLowSurrogate(after, prefix))) prefix--;
  if (suffix > 0 && (isLowSurrogate(before, before.length - suffix) || isLowSurrogate(after, after.length - suffix))) suffix--;
  return { index: prefix, remove: before.length - prefix - suffix, insert: after.slice(prefix, after.length - suffix) };
}

/** Where a position ends up after a remote change. Text inserted exactly at the position goes after it. */
export function shiftIndex(index: number, delta: Delta): number {
  let at = 0;
  for (const op of delta) {
    if (at >= index) break;
    if (op.retain) at += op.retain;
    else if (op.delete) index -= Math.min(op.delete, index - at);
    else if (typeof op.insert === "string") {
      index += op.insert.length;
      at += op.insert.length;
    }
  }
  return index;
}

export class TextBinding {
  private composing = false;
  private base: string;
  private remote: Delta[] = [];

  constructor(
    private readonly text: Y.Text,
    private readonly field: TextField,
    private readonly transact: (change: () => void) => void,
  ) {
    this.base = text.toString();
    field.value = this.base;
    text.observe(this.onSharedChange);
  }

  destroy() {
    if (this.composing) this.onCompositionEnd();
    this.text.unobserve(this.onSharedChange);
  }

  onInput = () => {
    if (!this.composing) this.push();
  };

  onCompositionStart = () => {
    this.composing = true;
  };

  onCompositionEnd = () => {
    this.composing = false;
    this.push();
  };

  /** Sends what the user typed since `base`, moved past whatever arrived in the meantime. */
  private push() {
    const change = diffText(this.base, this.field.value, this.field.selectionStart);
    const shift = (index: number) => this.remote.reduce(shiftIndex, index);
    const start = shift(change.index);
    const end = shift(change.index + change.remove);
    this.remote = [];
    if (change.remove > 0 || change.insert) {
      this.pushing = true;
      this.transact(() => {
        if (end > start) this.text.delete(start, end - start);
        if (change.insert) this.text.insert(start, change.insert);
      });
      this.pushing = false;
    }
    this.base = this.text.toString();
    if (this.field.value !== this.base) this.show(start + change.insert.length, start + change.insert.length);
  }

  private pushing = false;

  private onSharedChange = (event: Y.YTextEvent) => {
    if (this.pushing) return;
    if (this.composing) return void this.remote.push(event.delta);
    const { selectionStart, selectionEnd } = this.field;
    this.base = this.text.toString();
    this.show(shiftIndex(selectionStart, event.delta), shiftIndex(selectionEnd, event.delta));
  };

  private show(start: number, end: number) {
    this.field.value = this.base;
    this.field.setSelectionRange(start, end);
  }
}
