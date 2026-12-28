// A tree of directories and text files: where the notes are kept, as
// Markdown files in directories. Held in memory for now; a directory on
// disk can take its place once users have storage of their own.

/** What is in a directory. */
export interface Entry {
  readonly name: string;
  readonly kind: "file" | "directory";
}

export interface FileTimes {
  readonly created: number;
  readonly modified: number;
}

/** Paths are names joined with `/`, from the root, which is `""`. */
export interface Files {
  /** What is in the directory at `path`, by name; nothing if it is
   * none. */
  list(path: string): Entry[];
  /** The text of the file at `path`, if there is one. */
  read(path: string): string | undefined;
  /** Makes or replaces the file at `path`, in a directory that is. */
  write(path: string, text: string): void;
  times(path: string): FileTimes | undefined;
  /** Makes the directory at `path`, in one that is. */
  makeDirectory(path: string): void;
  /** Removes the file or directory at `path`, with all it holds. */
  remove(path: string): void;
  /** Moves the file or directory at `from` to `to`, which is not. */
  move(from: string, to: string): void;
}

type Node =
  | { kind: "file"; text: string; created: number; modified: number }
  | {
      kind: "directory";
      children: Map<string, Node>;
      created: number;
      modified: number;
    };

/** Files in memory, gone when the process ends. */
export class MemoryFiles implements Files {
  private readonly root: Node = {
    kind: "directory",
    children: new Map(),
    created: 0,
    modified: 0,
  };

  constructor(private readonly now: () => number = Date.now) {}

  private find(path: string): Node | undefined {
    let node: Node | undefined = this.root;
    for (const name of names(path)) {
      node = node?.kind === "directory" ? node.children.get(name) : undefined;
    }
    return node;
  }

  /** The directory that holds `path`, and its name there. */
  private parent(path: string): [Map<string, Node>, string] {
    const parts = names(path);
    const name = parts.pop();
    const directory = this.find(parts.join("/"));
    if (name === undefined || directory?.kind !== "directory") {
      throw new Error(`no directory holds ${path}`);
    }
    return [directory.children, name];
  }

  list(path: string): Entry[] {
    const node = this.find(path);
    if (node?.kind !== "directory") {
      return [];
    }
    return [...node.children].map(([name, child]) => ({
      name,
      kind: child.kind,
    }));
  }

  read(path: string): string | undefined {
    const node = this.find(path);
    return node?.kind === "file" ? node.text : undefined;
  }

  write(path: string, text: string): void {
    const [children, name] = this.parent(path);
    const old = children.get(name);
    if (old?.kind === "directory") {
      throw new Error(`${path} is a directory`);
    }
    const now = this.now();
    children.set(name, {
      kind: "file",
      text,
      created: old?.created ?? now,
      modified: now,
    });
  }

  times(path: string): FileTimes | undefined {
    const node = this.find(path);
    return node && { created: node.created, modified: node.modified };
  }

  makeDirectory(path: string): void {
    const [children, name] = this.parent(path);
    if (children.has(name)) {
      throw new Error(`${path} is there already`);
    }
    const now = this.now();
    children.set(name, {
      kind: "directory",
      children: new Map(),
      created: now,
      modified: now,
    });
  }

  remove(path: string): void {
    const [children, name] = this.parent(path);
    children.delete(name);
  }

  move(from: string, to: string): void {
    if (`${to}/`.startsWith(`${from}/`)) {
      throw new Error(`${from} cannot go into itself`);
    }
    const [source, name] = this.parent(from);
    const node = source.get(name);
    const [target, newName] = this.parent(to);
    if (node === undefined || target.has(newName)) {
      throw new Error(`cannot move ${from} to ${to}`);
    }
    source.delete(name);
    target.set(newName, node);
  }
}

function names(path: string): string[] {
  return path === "" ? [] : path.split("/");
}
