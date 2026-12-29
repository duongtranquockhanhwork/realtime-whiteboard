import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { diffText, shiftIndex, TextBinding, type TextField } from "../../src/board/textBinding";

class FakeField implements TextField {
  value = "";
  selectionStart = 0;
  selectionEnd = 0;
  setSelectionRange(start: number, end: number) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }
  type(at: number, removed: number, inserted: string) {
    this.value = this.value.slice(0, at) + inserted + this.value.slice(at + removed);
    this.setSelectionRange(at + inserted.length, at + inserted.length);
  }
}

function setup(initial: string) {
  const doc = new Y.Doc();
  const text = doc.getText();
  text.insert(0, initial);
  const field = new FakeField();
  const binding = new TextBinding(text, field, (change) => doc.transact(change));
  return { text, field, binding };
}

describe("diffText", () => {
  const apply = (before: string, { index, remove, insert }: ReturnType<typeof diffText>) =>
    before.slice(0, index) + insert + before.slice(index + remove);

  it("uses the caret to tell which of two equal letters is new", () => {
    expect(diffText("hello", "helllo", 3)).toEqual({ index: 2, remove: 0, insert: "l" });
    expect(diffText("hello", "helllo", 5)).toEqual({ index: 4, remove: 0, insert: "l" });
  });

  it("does not split an emoji", () => {
    const change = diffText("a😀", "a😁", 3); // these two share their first half
    expect(change).toEqual({ index: 1, remove: 2, insert: "😁" });
  });

  it("always turns one text into the other", () => {
    const letters = ["a", "b", "ư", "😀", "\n"];
    const word = () => Array.from({ length: Math.floor(Math.random() * 7) }, () => letters[Math.floor(Math.random() * 5)]).join("");
    for (let i = 0; i < 3000; i++) {
      const [before, after] = [word(), word()];
      const caret = Math.floor(Math.random() * (after.length + 1));
      expect(apply(before, diffText(before, after, caret)), JSON.stringify({ before, after, caret })).toBe(after);
    }
  });
});

describe("shiftIndex", () => {
  it("follows inserts and deletes made before the position", () => {
    expect(shiftIndex(5, [{ insert: "abc" }])).toBe(8);
    expect(shiftIndex(5, [{ retain: 5 }, { insert: "abc" }])).toBe(5);
    expect(shiftIndex(5, [{ retain: 3 }, { delete: 10 }])).toBe(3);
    expect(shiftIndex(5, [{ retain: 1 }, { delete: 2 }, { insert: "x" }])).toBe(4);
  });
});

describe("TextBinding", () => {
  it("sends typing and keeps the caret in place when somebody else types earlier in the text", () => {
    const { text, field, binding } = setup("world");
    field.type(5, 0, "!");
    binding.onInput();
    expect(text.toString()).toBe("world!");
    text.insert(0, "hello ");
    expect(field.value).toBe("hello world!");
    expect(field.selectionStart).toBe(12);
  });

  it("leaves a syllable alone while an input method is composing it, then puts it in the right place", () => {
    const { text, field, binding } = setup("xin ");
    binding.onCompositionStart();
    field.type(4, 0, "chaof");
    binding.onInput();
    text.insert(0, "A: "); // somebody else, in the middle of the syllable
    expect(field.value).toBe("xin chaof");
    expect(text.toString()).toBe("A: xin ");
    field.type(4, 5, "chào");
    binding.onCompositionEnd();
    expect(text.toString()).toBe("A: xin chào");
    expect(field.value).toBe("A: xin chào");
    expect(field.selectionStart).toBe(11);
  });
});
