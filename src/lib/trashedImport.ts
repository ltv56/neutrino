export type TrashedChoice = 'restore' | 'new' | null;

type Host = (title: string) => Promise<TrashedChoice>;

let host: Host | null = null;
// one question on screen at a time, whoever is importing
let queue: Promise<unknown> = Promise.resolve();

export function setTrashedImportHost(next: Host): () => void {
  host = next;
  return () => {
    if (host === next) host = null;
  };
}

export function askTrashedImport(title: string): Promise<TrashedChoice> {
  const answer = queue.then(() => (host ? host(title) : null));
  queue = answer.catch(() => {});
  return answer;
}
