/** Opens the browser's file dialog. Has to be called while handling a click or a key press. */
export function chooseFiles(accept: string, multiple: boolean, use: (files: File[]) => void) {
  const input = document.createElement("input");
  Object.assign(input, { type: "file", accept, multiple, hidden: true });
  input.onchange = () => {
    input.remove();
    use([...(input.files ?? [])]);
  };
  input.oncancel = () => input.remove();
  document.body.append(input); // iPhones ignore an input that is not in the page
  input.click();
}

export function download(content: Blob, name: string) {
  const url = URL.createObjectURL(content);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
